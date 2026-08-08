mod menu;

use bytes::Bytes;
use keyring::Entry;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio_stream::wrappers::ReceiverStream;
use tokio_util::io::ReaderStream;

const SERVICE: &str = "com.webdav.client";
const OPEN_TEMP_DIR: &str = "webdav-client-open";

type PutChunk = Result<Bytes, std::io::Error>;

struct PutSession {
  tx: Option<tokio::sync::mpsc::Sender<PutChunk>>,
  handle: Option<tauri::async_runtime::JoinHandle<Result<(), String>>>,
}

static PUT_SESSIONS: LazyLock<Mutex<HashMap<String, PutSession>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));

/// Cooperative cancel for long native transfers (download / path upload).
static TRANSFER_CANCEL: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));

fn register_transfer_cancel(id: &str) -> Arc<AtomicBool> {
  let flag = Arc::new(AtomicBool::new(false));
  if let Ok(mut map) = TRANSFER_CANCEL.lock() {
    map.insert(id.to_string(), flag.clone());
  }
  flag
}

fn unregister_transfer_cancel(id: &str) {
  if let Ok(mut map) = TRANSFER_CANCEL.lock() {
    map.remove(id);
  }
}

struct TransferCancelGuard(String);

impl Drop for TransferCancelGuard {
  fn drop(&mut self) {
    unregister_transfer_cancel(&self.0);
  }
}

#[tauri::command]
fn cancel_native_transfer(id: String) -> Result<(), String> {
  if id.is_empty() {
    return Ok(());
  }
  if let Ok(map) = TRANSFER_CANCEL.lock() {
    if let Some(flag) = map.get(&id) {
      flag.store(true, Ordering::SeqCst);
    }
  }
  Ok(())
}

#[tauri::command]
fn secret_get(key: String) -> Result<Option<String>, String> {
  let entry = Entry::new(SERVICE, &key).map_err(|e| e.to_string())?;
  match entry.get_password() {
    Ok(v) => Ok(Some(v)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> Result<(), String> {
  let entry = Entry::new(SERVICE, &key).map_err(|e| e.to_string())?;
  entry.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete(key: String) -> Result<(), String> {
  let entry = Entry::new(SERVICE, &key).map_err(|e| e.to_string())?;
  match entry.delete_credential() {
    Ok(()) => Ok(()),
    Err(keyring::Error::NoEntry) => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

fn sanitize_file_name(name: &str) -> String {
  let base = name
    .rsplit(['/', '\\'])
    .next()
    .unwrap_or("file")
    .trim();
  let cleaned: String = base
    .chars()
    .map(|c| match c {
      '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\0' => '_',
      c if c.is_control() => '_',
      c => c,
    })
    .collect();
  if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
    "file".into()
  } else {
    cleaned
  }
}

fn open_temp_dir() -> Result<PathBuf, String> {
  let dir = std::env::temp_dir().join(OPEN_TEMP_DIR);
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

fn unique_temp_path(dir: &Path, file_name: &str) -> PathBuf {
  let candidate = dir.join(file_name);
  if !candidate.exists() {
    return candidate;
  }
  let stem = Path::new(file_name)
    .file_stem()
    .and_then(|s| s.to_str())
    .unwrap_or("file");
  let ext = Path::new(file_name)
    .extension()
    .and_then(|s| s.to_str())
    .map(|e| format!(".{e}"))
    .unwrap_or_default();
  let stamp = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  dir.join(format!("{stem}-{stamp}{ext}"))
}

fn write_temp_bytes(file_name: &str, contents: &[u8]) -> Result<PathBuf, String> {
  let dir = open_temp_dir()?;
  let safe = sanitize_file_name(file_name);
  let path = unique_temp_path(&dir, &safe);
  std::fs::write(&path, contents).map_err(|e| e.to_string())?;
  Ok(path)
}

fn http_status_err(status: tauri_plugin_http::reqwest::StatusCode, body: String) -> String {
  let snippet: String = body.chars().take(200).collect();
  let base = if snippet.is_empty() {
    format!("WebDAV {status}")
  } else {
    format!("WebDAV {status}: {snippet}")
  };
  // 502 on multi-GB PUTs is usually a reverse proxy / gateway limit, not our client buffer.
  if status.as_u16() == 502 {
    format!("{base} (often a proxy/server limit on large uploads)")
  } else {
    base
  }
}

fn http_client() -> Result<tauri_plugin_http::reqwest::Client, String> {
  tauri_plugin_http::reqwest::Client::builder()
    .connect_timeout(std::time::Duration::from_secs(60))
    // Multi-GB WebDAV PUTs/GETs — generous ceiling (reqwest 0.12 has no "None").
    .timeout(std::time::Duration::from_secs(24 * 60 * 60))
    .build()
    .map_err(|e| e.to_string())
}

fn apply_put_headers(
  mut req: tauri_plugin_http::reqwest::RequestBuilder,
  headers: &HashMap<String, String>,
  content_type: &str,
  content_length: Option<u64>,
) -> tauri_plugin_http::reqwest::RequestBuilder {
  let mut has_ct = false;
  for (key, value) in headers {
    if key.eq_ignore_ascii_case("content-type") {
      has_ct = true;
    }
    req = req.header(key, value);
  }
  if !has_ct {
    req = req.header(
      tauri_plugin_http::reqwest::header::CONTENT_TYPE,
      content_type,
    );
  }
  if let Some(len) = content_length {
    req = req.header(
      tauri_plugin_http::reqwest::header::CONTENT_LENGTH,
      len.to_string(),
    );
  }
  req
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DroppedUploadFile {
  path: String,
  name: String,
  relative_path: String,
  size: u64,
}

fn push_file(out: &mut Vec<DroppedUploadFile>, path: &Path, relative_path: String) -> Result<(), String> {
  let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
  if !meta.is_file() {
    return Ok(());
  }
  let name = path
    .file_name()
    .and_then(|s| s.to_str())
    .unwrap_or("file")
    .to_string();
  out.push(DroppedUploadFile {
    path: path.to_string_lossy().into_owned(),
    name,
    relative_path,
    size: meta.len(),
  });
  Ok(())
}

fn walk_dir(dir: &Path, prefix: &str, out: &mut Vec<DroppedUploadFile>) -> Result<(), String> {
  let entries = std::fs::read_dir(dir).map_err(|e| e.to_string())?;
  for entry in entries {
    let entry = entry.map_err(|e| e.to_string())?;
    let path = entry.path();
    let name = entry.file_name().to_string_lossy().into_owned();
    if name == ".DS_Store" || name == "Thumbs.db" {
      continue;
    }
    let rel = if prefix.is_empty() {
      name.clone()
    } else {
      format!("{prefix}/{name}")
    };
    let ft = entry.file_type().map_err(|e| e.to_string())?;
    if ft.is_dir() {
      walk_dir(&path, &rel, out)?;
    } else if ft.is_file() {
      push_file(out, &path, rel)?;
    }
  }
  Ok(())
}

/// Native open dialog (rfd) — files or folders for upload.
#[tauri::command]
async fn pick_upload_paths(directory: bool) -> Result<Vec<String>, String> {
  let dialog = rfd::AsyncFileDialog::new();
  let handles = if directory {
    dialog.pick_folders().await
  } else {
    dialog.pick_files().await
  };
  Ok(
    handles
      .unwrap_or_default()
      .into_iter()
      .map(|h| h.path().to_string_lossy().into_owned())
      .collect(),
  )
}

/// Expand OS-drop paths (files + folders) into a flat upload list with relative paths.
#[tauri::command]
fn expand_upload_paths(paths: Vec<String>) -> Result<Vec<DroppedUploadFile>, String> {
  let mut out = Vec::new();
  for raw in paths {
    let path = PathBuf::from(&raw);
    if !path.exists() {
      continue;
    }
    if path.is_file() {
      let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();
      push_file(&mut out, &path, name)?;
    } else if path.is_dir() {
      let root_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("folder")
        .to_string();
      walk_dir(&path, &root_name, &mut out)?;
    }
  }
  Ok(out)
}

/// Write bytes under OS temp and return the absolute path (PDF preview via asset protocol).
#[tauri::command]
fn write_temp_file(file_name: String, contents: Vec<u8>) -> Result<String, String> {
  let path = write_temp_bytes(&file_name, &contents)?;
  Ok(path.to_string_lossy().into_owned())
}

/// Start a streaming PUT: JS feeds chunks, Rust streams them to the server (no temp copy).
/// Used for `<input type=file>` picks where we only have a browser `File`, not a path.
#[tauri::command]
fn start_put_stream(
  url: String,
  headers: HashMap<String, String>,
  content_type: String,
  content_length: u64,
) -> Result<String, String> {
  let stamp = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  let id = format!("put-{stamp}");
  let (tx, rx) = tokio::sync::mpsc::channel::<PutChunk>(8);
  let stream = ReceiverStream::new(rx);
  let body = tauri_plugin_http::reqwest::Body::wrap_stream(stream);

  let handle = tauri::async_runtime::spawn(async move {
    let client = http_client()?;
    let req = apply_put_headers(
      client.put(&url),
      &headers,
      &content_type,
      Some(content_length),
    );
    let response = req.body(body).send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if status.is_success() {
      return Ok(());
    }
    let body = response.text().await.unwrap_or_default();
    Err(http_status_err(status, body))
  });

  PUT_SESSIONS
    .lock()
    .map_err(|_| "put session lock poisoned".to_string())?
    .insert(
      id.clone(),
      PutSession {
        tx: Some(tx),
        handle: Some(handle),
      },
    );
  Ok(id)
}

#[tauri::command]
async fn write_put_stream_chunk(id: String, contents: Vec<u8>) -> Result<(), String> {
  let tx = {
    let sessions = PUT_SESSIONS
      .lock()
      .map_err(|_| "put session lock poisoned".to_string())?;
    sessions
      .get(&id)
      .and_then(|s| s.tx.clone())
      .ok_or_else(|| "unknown put stream".to_string())?
  };
  tx.send(Ok(Bytes::from(contents)))
    .await
    .map_err(|_| "put stream closed".to_string())?;
  Ok(())
}

#[tauri::command]
async fn finish_put_stream(id: String) -> Result<(), String> {
  let handle = {
    let mut sessions = PUT_SESSIONS
      .lock()
      .map_err(|_| "put session lock poisoned".to_string())?;
    let mut session = sessions
      .remove(&id)
      .ok_or_else(|| "unknown put stream".to_string())?;
    session.tx.take();
    session
      .handle
      .take()
      .ok_or_else(|| "put stream already finished".to_string())?
  };
  handle
    .await
    .map_err(|e| format!("put task join: {e}"))?
}

#[tauri::command]
async fn cancel_put_stream(id: String) -> Result<(), String> {
  let handle = {
    let mut sessions = PUT_SESSIONS
      .lock()
      .map_err(|_| "put session lock poisoned".to_string())?;
    let Some(mut session) = sessions.remove(&id) else {
      return Ok(());
    };
    session.tx.take();
    session.handle.take()
  };
  if let Some(handle) = handle {
    handle.abort();
  }
  Ok(())
}

/// Stream a local file path as HTTP PUT — full disk speed, no JS re-read.
/// Optional `progress_event` receives 0–100 while bytes are read from disk / sent.
/// Pass `cancel_id` + `cancel_native_transfer` to abort mid-upload.
#[tauri::command]
async fn upload_path_put(
  app: tauri::AppHandle,
  path: String,
  url: String,
  headers: HashMap<String, String>,
  content_type: String,
  progress_event: Option<String>,
  cancel_id: Option<String>,
) -> Result<(), String> {
  use futures_util::StreamExt;
  use tauri::Emitter;

  let path = PathBuf::from(path);
  if !path.is_file() {
    return Err("not a file".into());
  }
  let cancel_id = cancel_id
    .filter(|s| !s.is_empty())
    .or_else(|| progress_event.clone().filter(|s| !s.is_empty()));
  let cancel_flag = cancel_id
    .as_ref()
    .map(|id| register_transfer_cancel(id));
  let _cancel_guard = cancel_id.map(TransferCancelGuard);

  let file = tokio::fs::File::open(&path)
    .await
    .map_err(|e| e.to_string())?;
  let len = file.metadata().await.map_err(|e| e.to_string())?.len();
  let mut reader = ReaderStream::new(file);
  let progress_event = progress_event.filter(|s| !s.is_empty());
  let (tx, rx) = tokio::sync::mpsc::channel::<PutChunk>(8);
  let pump = tauri::async_runtime::spawn({
    let app = app.clone();
    let progress_event = progress_event.clone();
    let cancel_flag = cancel_flag.clone();
    async move {
      let mut sent: u64 = 0;
      let mut last_pct: u32 = 0;
      while let Some(next) = reader.next().await {
        if cancel_flag
          .as_ref()
          .is_some_and(|f| f.load(Ordering::SeqCst))
        {
          break;
        }
        match next {
          Ok(chunk) => {
            sent = sent.saturating_add(chunk.len() as u64);
            if let Some(ref ev) = progress_event {
              if len > 0 {
                let pct = ((sent.saturating_mul(100)) / len).min(99) as u32;
                if pct != last_pct {
                  last_pct = pct;
                  let _ = app.emit(ev, pct);
                }
              }
            }
            if tx.send(Ok(chunk)).await.is_err() {
              break;
            }
          }
          Err(e) => {
            let _ = tx.send(Err(e)).await;
            break;
          }
        }
      }
    }
  });
  let body = tauri_plugin_http::reqwest::Body::wrap_stream(ReceiverStream::new(rx));

  let client = http_client()?;
  let req = apply_put_headers(client.put(&url), &headers, &content_type, Some(len));
  let response = match req.body(body).send().await {
    Ok(r) => r,
    Err(e) => {
      let _ = pump.await;
      if cancel_flag
        .as_ref()
        .is_some_and(|f| f.load(Ordering::SeqCst))
      {
        return Err("canceled".into());
      }
      return Err(e.to_string());
    }
  };
  let _ = pump.await;
  if cancel_flag
    .as_ref()
    .is_some_and(|f| f.load(Ordering::SeqCst))
  {
    return Err("canceled".into());
  }
  let status = response.status();
  if status.is_success() {
    if let Some(ref ev) = progress_event {
      let _ = app.emit(ev, 100u32);
    }
    return Ok(());
  }
  let body = response.text().await.unwrap_or_default();
  Err(http_status_err(status, body))
}

/// Write bytes under OS temp and open with the default app (preview “Open”, etc.).
#[tauri::command]
fn open_bytes_as_file(file_name: String, contents: Vec<u8>) -> Result<(), String> {
  let path = write_temp_bytes(&file_name, &contents)?;
  tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())?;
  Ok(())
}

/// Native Save dialog + write. Returns `false` if the user cancelled.
#[tauri::command]
async fn save_bytes_as_file(file_name: String, contents: Vec<u8>) -> Result<bool, String> {
  let safe = sanitize_file_name(&file_name);
  let picked = rfd::AsyncFileDialog::new()
    .set_file_name(&safe)
    .save_file()
    .await;
  let Some(handle) = picked else {
    return Ok(false);
  };
  let path = handle.path().to_path_buf();
  tauri::async_runtime::spawn_blocking(move || std::fs::write(path, contents))
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
  Ok(true)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadFileResult {
  ok: bool,
  canceled: bool,
  path: Option<String>,
  bytes_written: u64,
  total_bytes: Option<u64>,
  error: Option<String>,
}

/// Remove a partial download left after cancel (no leftover incomplete files).
async fn discard_canceled_download(path: &Path) {
  let _ = tokio::fs::remove_file(path).await;
}

fn canceled_download_result() -> DownloadFileResult {
  DownloadFileResult {
    ok: false,
    canceled: true,
    path: None,
    bytes_written: 0,
    total_bytes: None,
    error: None,
  }
}

/// Save dialog + stream HTTP GET straight to disk (no giant JS/IPC buffer).
/// Pass `resume_path` + `resume_from` to append via HTTP Range (skips the dialog).
/// Pass `to_temp` to write under OS temp (skips Save dialog) — “Open with default app”.
/// Pass `open_after` to open the finished file with the OS default handler.
/// Pass `cancel_id` + `cancel_native_transfer` to abort mid-download.
#[tauri::command]
async fn download_url_to_file(
  app: tauri::AppHandle,
  url: String,
  headers: HashMap<String, String>,
  file_name: String,
  progress_event: String,
  resume_path: Option<String>,
  resume_from: Option<u64>,
  cancel_id: Option<String>,
  to_temp: Option<bool>,
  open_after: Option<bool>,
) -> Result<DownloadFileResult, String> {
  use futures_util::StreamExt;
  use std::io::SeekFrom;
  use tauri::Emitter;
  use tokio::io::{AsyncSeekExt, AsyncWriteExt};

  let to_temp = to_temp.unwrap_or(false);
  let open_after = open_after.unwrap_or(false);

  let cancel_id = cancel_id
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| progress_event.clone());
  let cancel_flag = register_transfer_cancel(&cancel_id);
  let _cancel_guard = TransferCancelGuard(cancel_id);

  let mut resume_from = resume_from.unwrap_or(0);
  let path = if to_temp {
    resume_from = 0;
    let dir = open_temp_dir()?;
    let safe = sanitize_file_name(&file_name);
    unique_temp_path(&dir, &safe)
  } else if let Some(existing) = resume_path.filter(|p| !p.is_empty()) {
    PathBuf::from(existing)
  } else {
    resume_from = 0;
    let safe = sanitize_file_name(&file_name);
    let picked = rfd::AsyncFileDialog::new()
      .set_file_name(&safe)
      .save_file()
      .await;
    let Some(handle) = picked else {
      return Ok(DownloadFileResult {
        ok: false,
        canceled: true,
        path: None,
        bytes_written: 0,
        total_bytes: None,
        error: None,
      });
    };
    handle.path().to_path_buf()
  };
  let path_str = path.to_string_lossy().to_string();

  if cancel_flag.load(Ordering::SeqCst) {
    // Resume cancel: discard incomplete file. Fresh pick: nothing written yet.
    discard_canceled_download(&path).await;
    return Ok(canceled_download_result());
  }

  let client = http_client()?;
  let mut req = client.get(&url);
  for (key, value) in &headers {
    // Caller may already set Range; we override when resuming.
    if key.eq_ignore_ascii_case("range") {
      continue;
    }
    req = req.header(key, value);
  }
  if resume_from > 0 {
    req = req.header("Range", format!("bytes={}-", resume_from));
  }

  let response = match req.send().await {
    Ok(r) => r,
    Err(e) => {
      let canceled = cancel_flag.load(Ordering::SeqCst);
      if canceled {
        discard_canceled_download(&path).await;
        return Ok(canceled_download_result());
      }
      return Ok(DownloadFileResult {
        ok: false,
        canceled: false,
        path: Some(path_str),
        bytes_written: resume_from,
        total_bytes: None,
        error: Some(e.to_string()),
      });
    }
  };
  let status = response.status();

  // Server ignored Range → rewrite from scratch.
  let mut restart = false;
  if resume_from > 0 && status.as_u16() == 200 {
    restart = true;
    resume_from = 0;
  }
  if resume_from > 0 && status.as_u16() == 416 {
    if open_after {
      tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())?;
    }
    return Ok(DownloadFileResult {
      ok: true,
      canceled: false,
      path: Some(path_str),
      bytes_written: resume_from,
      total_bytes: Some(resume_from),
      error: None,
    });
  }
  if !status.is_success() && status.as_u16() != 206 {
    let body = response.text().await.unwrap_or_default();
    return Ok(DownloadFileResult {
      ok: false,
      canceled: false,
      path: Some(path_str),
      bytes_written: resume_from,
      total_bytes: None,
      error: Some(http_status_err(status, body)),
    });
  }

  let mut total_bytes: Option<u64> = None;
  if let Some(cr) = response
    .headers()
    .get(tauri_plugin_http::reqwest::header::CONTENT_RANGE)
  {
    if let Ok(s) = cr.to_str() {
      if let Some(rest) = s.rsplit('/').next() {
        if rest != "*" {
          if let Ok(n) = rest.trim().parse::<u64>() {
            total_bytes = Some(n);
          }
        }
      }
    }
  }
  let content_len = response.content_length().unwrap_or(0);
  if total_bytes.is_none() && content_len > 0 {
    total_bytes = Some(if restart || resume_from == 0 {
      content_len
    } else {
      resume_from.saturating_add(content_len)
    });
  }

  let mut stream = response.bytes_stream();
  let mut file = if resume_from > 0 && !restart {
    let mut f = tokio::fs::OpenOptions::new()
      .write(true)
      .create(true)
      .open(&path)
      .await
      .map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(resume_from))
      .await
      .map_err(|e| e.to_string())?;
    f
  } else {
    tokio::fs::File::create(&path)
      .await
      .map_err(|e| e.to_string())?
  };

  let mut received: u64 = resume_from;
  let mut last_pct: u32 = 0;
  while let Some(chunk) = stream.next().await {
    if cancel_flag.load(Ordering::SeqCst) {
      let _ = file.flush().await;
      drop(file);
      discard_canceled_download(&path).await;
      return Ok(canceled_download_result());
    }
    let chunk = match chunk {
      Ok(c) => c,
      Err(e) => {
        let _ = file.flush().await;
        let canceled = cancel_flag.load(Ordering::SeqCst);
        if canceled {
          drop(file);
          discard_canceled_download(&path).await;
          return Ok(canceled_download_result());
        }
        return Ok(DownloadFileResult {
          ok: false,
          canceled: false,
          path: Some(path_str),
          bytes_written: received,
          total_bytes,
          error: Some(e.to_string()),
        });
      }
    };
    if let Err(e) = file.write_all(&chunk).await {
      let _ = file.flush().await;
      return Ok(DownloadFileResult {
        ok: false,
        canceled: false,
        path: Some(path_str),
        bytes_written: received,
        total_bytes,
        error: Some(e.to_string()),
      });
    }
    received += chunk.len() as u64;
    if let Some(total) = total_bytes.filter(|t| *t > 0) {
      let pct = ((received.saturating_mul(100)) / total).min(99) as u32;
      if pct != last_pct {
        last_pct = pct;
        let _ = app.emit(&progress_event, pct);
      }
    } else if received > resume_from && last_pct < 50 {
      last_pct = 50;
      let _ = app.emit(&progress_event, 50u32);
    }
  }
  if cancel_flag.load(Ordering::SeqCst) {
    let _ = file.flush().await;
    drop(file);
    discard_canceled_download(&path).await;
    return Ok(canceled_download_result());
  }
  file.flush().await.map_err(|e| e.to_string())?;
  drop(file);
  let _ = app.emit(&progress_event, 100u32);
  if open_after {
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|e| e.to_string())?;
  }
  Ok(DownloadFileResult {
    ok: true,
    canceled: false,
    path: Some(path_str),
    bytes_written: received,
    total_bytes: total_bytes.or(Some(received)),
    error: None,
  })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DragOutFile {
  name: String,
  contents: Vec<u8>,
}

fn start_drag_paths(window: &tauri::WebviewWindow, paths: Vec<PathBuf>) -> Result<(), String> {
  if paths.is_empty() {
    return Err("no files to drag".into());
  }
  let icon = drag::Image::File(
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("icons/32x32.png"),
  );
  let item = drag::DragItem::Files(paths);
  let on_done = |_result: drag::DragResult, _pos: drag::CursorPosition| {};
  let opts = drag::Options {
    mode: drag::DragMode::Copy,
    ..Default::default()
  };

  #[cfg(target_os = "linux")]
  {
    let gtk_window = window.gtk_window().map_err(|e| e.to_string())?;
    drag::start_drag(&gtk_window, item, icon, on_done, opts).map_err(|e| e.to_string())
  }
  #[cfg(not(target_os = "linux"))]
  {
    drag::start_drag(window, item, icon, on_done, opts).map_err(|e| e.to_string())
  }
}

/// Write files under OS temp, then start a native drag-out to Finder/Explorer.
#[tauri::command]
async fn drag_out_files(
  window: tauri::WebviewWindow,
  files: Vec<DragOutFile>,
) -> Result<(), String> {
  if files.is_empty() {
    return Err("no files to drag".into());
  }
  let mut paths = Vec::with_capacity(files.len());
  for file in files {
    let path = write_temp_bytes(&file.name, &file.contents)?;
    let canon = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    paths.push(canon);
  }

  let (tx, rx) = std::sync::mpsc::channel();
  let win = window.clone();
  window
    .run_on_main_thread(move || {
      let _ = tx.send(start_drag_paths(&win, paths));
    })
    .map_err(|e| e.to_string())?;
  tauri::async_runtime::spawn_blocking(move || rx.recv())
    .await
    .map_err(|e| e.to_string())?
    .map_err(|_| "drag cancelled".to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_opener::init())
    .setup(|app| {
      menu::install_menu(app.handle())?;
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      secret_get,
      secret_set,
      secret_delete,
      write_temp_file,
      pick_upload_paths,
      expand_upload_paths,
      start_put_stream,
      write_put_stream_chunk,
      finish_put_stream,
      cancel_put_stream,
      cancel_native_transfer,
      upload_path_put,
      open_bytes_as_file,
      save_bytes_as_file,
      download_url_to_file,
      drag_out_files
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
