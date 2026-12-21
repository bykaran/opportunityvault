const $ = id => document.getElementById(id);
chrome.storage.local.get(['appUrl', 'url', 'key']).then(c => { $('appUrl').value = c.appUrl || ''; $('url').value = c.url || ''; $('key').value = c.key || ''; });
$('code').oninput = () => {
  try { const j = JSON.parse(atob($('code').value.trim())); if (typeof j.url === 'string' && typeof j.key === 'string') { $('appUrl').value = j.appUrl || ''; $('url').value = j.url; $('key').value = j.key; } } catch { /* not a valid code yet */ }
};
$('s').onclick = async () => {
  const url = $('url').value.trim().replace(/\/$/, '');
  if (url && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) { $('msg').className = 'err'; $('msg').textContent = 'Supabase URL should look like https://xxxx.supabase.co'; return; }
  await chrome.storage.local.set({ appUrl: $('appUrl').value.trim(), url, key: $('key').value.trim() });
  $('msg').className = 'ok'; $('msg').textContent = 'Saved.';
};
