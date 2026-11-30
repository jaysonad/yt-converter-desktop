// Page logic. Talks to the app only through window.api (see preload.js).
const $ = (id) => document.getElementById(id);
const form = $("form"), urlInput = $("url"), go = $("go");
const progress = $("progress"), fill = $("fill"), status = $("status"), cancelBtn = $("cancel");
const errorEl = $("error"), done = $("done"), doneName = $("done-name"), showBtn = $("show");
const formatButtons = [...document.querySelectorAll("[data-format]")];

let format = "mp3";
let busy = false;
let savedFile = null;

for (const btn of formatButtons) {
  btn.addEventListener("click", () => {
    format = btn.dataset.format;
    for (const b of formatButtons) {
      const on = b === btn;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    }
  });
}

urlInput.addEventListener("input", () => { go.disabled = busy || !urlInput.value.trim(); });

function setBusy(on) {
  busy = on;
  urlInput.disabled = on;
  for (const b of formatButtons) b.disabled = on;
  go.disabled = on || !urlInput.value.trim();
  go.textContent = on ? "Converting…" : "Convert";
  progress.hidden = !on;
  cancelBtn.disabled = false;
}

function setProgress(p) {
  if (p.stage === "download") {
    fill.classList.remove("indeterminate");
    fill.style.width = `${Math.min(100, p.percent)}%`;
    status.textContent = `Downloading… ${Math.floor(p.percent)}%`;
  } else if (p.stage === "convert") {
    fill.style.width = "";
    fill.classList.add("indeterminate");
    status.textContent = format === "mp3" ? "Converting to MP3…" : "Merging video and audio…";
  }
}

window.api.onProgress(setProgress);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  errorEl.hidden = true;
  done.hidden = true;
  setBusy(true);
  fill.style.width = "";
  fill.classList.add("indeterminate");
  status.textContent = "Getting video info…";

  const result = await window.api.convert(urlInput.value, format);
  setBusy(false);

  if (result.ok) {
    savedFile = result.file;
    doneName.textContent = result.name;
    done.hidden = false;
    urlInput.value = "";
    go.disabled = true;
  } else if (result.error !== "Cancelled.") {
    errorEl.textContent = result.error;
    errorEl.hidden = false;
  }
});

cancelBtn.addEventListener("click", () => {
  cancelBtn.disabled = true;
  status.textContent = "Cancelling…";
  window.api.cancel();
});

showBtn.addEventListener("click", () => { if (savedFile) window.api.showFile(savedFile); });
