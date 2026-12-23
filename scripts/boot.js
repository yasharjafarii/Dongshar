// Kept inline with a CSP hash so a stalled script cannot hide the retry control.
(() => {
  const boot = document.getElementById("boot");
  const retry = document.getElementById("boot-retry");
  const style = document.getElementById("app-style");
  style.addEventListener("load", () => { style.media = "all"; });
  if (style.sheet) style.media = "all";
  let attempt = 0, timer, script;
  const failed = () => {
    if (!boot.isConnected) return;
    boot.querySelector("span").textContent = "دریافت برنامه کامل نشد. دوباره تلاش کنید.";
    retry.hidden = false;
  };
  const load = () => {
    if (window.dongLoaded) { location.reload(); return; }
    clearTimeout(timer);
    script?.remove();
    retry.hidden = true;
    boot.querySelector("span").textContent = "در حال دریافت برنامه…";
    script = document.createElement("script");
    script.src = boot.dataset.entry + (attempt++ ? "?retry=" + Date.now() : "");
    script.async = true;
    script.onerror = failed;
    script.onload = () => { clearTimeout(timer); if (!window.dongReady) failed(); };
    document.head.append(script);
    timer = setTimeout(failed, 12000);
  };
  retry.addEventListener("click", load);
  load();
})();
