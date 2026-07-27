//! Native app menu (About / Edit / Window).

use tauri::menu::{AboutMetadata, MenuBuilder, SubmenuBuilder};
use tauri::{AppHandle, Runtime};

fn about_metadata<R: Runtime>(app: &AppHandle<R>) -> AboutMetadata<'_> {
  AboutMetadata {
    name: Some("WebDAV Client".into()),
    version: Some(env!("CARGO_PKG_VERSION").into()),
    short_version: None,
    authors: Some(vec!["TiarApps".into()]),
    comments: Some("Browse and manage WebDAV servers.".into()),
    copyright: Some("Copyright © 2026 TiarApps".into()),
    license: Some("Apache-2.0".into()),
    website: Some("https://tiarait.github.io/".into()),
    website_label: Some("TiarApps".into()),
    credits: None,
    icon: app.default_window_icon().cloned(),
  }
}

pub fn install_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
  let about = about_metadata(app);

  let edit = SubmenuBuilder::new(app, "Edit")
    .undo()
    .redo()
    .separator()
    .cut()
    .copy()
    .paste()
    .select_all()
    .build()?;

  let window = SubmenuBuilder::new(app, "Window")
    .minimize()
    .maximize()
    .separator()
    .close_window()
    .build()?;

  #[cfg(target_os = "macos")]
  let menu = {
    let app_submenu = SubmenuBuilder::new(app, "WebDAV Client")
      .about(Some(about))
      .separator()
      .services()
      .separator()
      .hide()
      .hide_others()
      .show_all()
      .separator()
      .quit()
      .build()?;
    MenuBuilder::new(app)
      .item(&app_submenu)
      .item(&edit)
      .item(&window)
      .build()?
  };

  #[cfg(not(target_os = "macos"))]
  let menu = {
    let help = SubmenuBuilder::new(app, "Help")
      .about(Some(about))
      .build()?;
    let file = SubmenuBuilder::new(app, "File").quit().build()?;
    MenuBuilder::new(app)
      .item(&file)
      .item(&edit)
      .item(&window)
      .item(&help)
      .build()?
  };

  app.set_menu(menu)?;
  Ok(())
}
