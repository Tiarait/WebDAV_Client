/**
 * Host Basic-Auth logout (embed / builtin server), ported from pred user-menu.
 * Clears client auth, hits GET /logout, flushes browser Basic cache, reloads.
 */
export function performHostLogout(): void {
  const finish = () => {
    try {
      window.location.reload();
    } catch {
      window.location.href = window.location.pathname || '/';
    }
  };

  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/logout', true);
    xhr.onreadystatechange = () => {
      if (xhr.readyState !== 4) return;
      try {
        const bad = new XMLHttpRequest();
        bad.open('GET', window.location.pathname || '/', true, 'logout', 'logout');
        bad.onreadystatechange = () => {
          if (bad.readyState !== 4) return;
          finish();
        };
        bad.onerror = finish;
        bad.send();
      } catch {
        finish();
      }
    };
    xhr.onerror = finish;
    xhr.send();
  } catch {
    finish();
  }
}
