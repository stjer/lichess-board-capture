const DEFAULTS = { position: 'right', showCopy: true, showSave: true };
const $ = (s) => document.querySelector(s);
let timer;

function flash() {
  $('#status').textContent = '저장됨 ✔';
  clearTimeout(timer);
  timer = setTimeout(() => ($('#status').textContent = ''), 1500);
}

function save() {
  const position = document.querySelector('input[name=position]:checked').value;
  chrome.storage.sync
    .set({ position, showCopy: $('#showCopy').checked, showSave: $('#showSave').checked })
    .then(flash);
}

chrome.storage.sync.get(DEFAULTS).then((s) => {
  document.querySelector(`input[name=position][value=${s.position}]`).checked = true;
  $('#showCopy').checked = s.showCopy;
  $('#showSave').checked = s.showSave;
  document.querySelectorAll('input').forEach((el) => el.addEventListener('change', save));
});
