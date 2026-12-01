(() => {
  "use strict";
  const P = window.PHOTOS || [];
  const DAYS = window.DAYS || {};
  const N = P.length;
  const $ = (s, el = document) => el.querySelector(s);

  const lb = $("#lb");
  const stage = $(".lb-stage", lb);
  const img = $(".lb-img", lb);
  const elCount = $(".lb-count", lb);
  const elTime = $(".lb-time", lb);
  const btnDl = $(".btn-dl", lb);
  const btnLabel = $(".btn-label", lb);
  const btnSize = $(".btn-size", lb);
  const btnDrive = $(".btn-drive", lb);
  const btnPrev = $(".lb-prev", lb);
  const btnNext = $(".lb-next", lb);
  const btnClose = $(".lb-close", lb);
  const hint = $(".lb-hint", lb);

  const tiles = [];
  document.querySelectorAll(".ph").forEach((a) => { tiles[+a.dataset.i] = a; });
  const key = (p) => p.f.replace(/\.jpg$/i, "");
  const byKey = new Map(P.map((p, i) => [key(p), i]));
  const fmtMB = (mb) => mb.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " MB";

  let cur = -1;
  let pushed = false;     // lightbox mở bằng pushState: đóng thì history.back()
  let lastFocus = null;

  // Link tải (bấm link): Drive trả file gốc. Drive chặn trang khác đọc link này bằng fetch,
  // nên nút Lưu vào Ảnh đọc bản gốc qua lh3 "=d" (cho phép CORS, đúng từng byte file gốc).
  const dlUrl = (id) => "https://drive.usercontent.google.com/download?id=" + encodeURIComponent(id) + "&export=download";
  const rawUrl = (id) => "https://lh3.googleusercontent.com/d/" + encodeURIComponent(id) + "=d";

  // iPhone/iPad: tải ảnh gốc vào trang rồi mở bảng Chia sẻ, chọn "Lưu hình ảnh" là vào thẳng app Ảnh.
  // Android và máy tính: tải file như bình thường (Android tự hiện ảnh trong Thư viện, album Download).
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const canShareFiles = (() => {
    try {
      return !!(navigator.share && navigator.canShare &&
        navigator.canShare({ files: [new File([new Blob(["x"])], "x.jpg", { type: "image/jpeg" })] }));
    } catch (e) { return false; }
  })();
  const saveToPhotos = isIOS && canShareFiles;
  hint.textContent = saveToPhotos
    ? "Bấm Lưu vào Ảnh, chờ tải xong rồi chọn Lưu hình ảnh. Ảnh gốc giữ nguyên chất lượng và ngày chụp."
    : isIOS
      ? "Trên iPhone, ảnh tải về nằm trong app Tệp, mục Tải về. Mở ảnh đó, bấm Chia sẻ rồi chọn Lưu hình ảnh để đưa vào app Ảnh."
      : isAndroid
        ? "Ảnh tải về nằm trong thư mục Download và hiện luôn trong Thư viện ảnh của máy."
        : "";

  let job = null;   // ảnh gốc của nút Lưu vào Ảnh: { i, ctrl, file, failed }
  const SAVE_TEXT = {
    idle: "Lưu vào Ảnh",
    loading: "Đang tải ảnh gốc",
    ready: "Bấm để lưu vào Ảnh",
    error: "Tải file gốc về app Tệp",   // không lấy được để lưu thẳng: nút thành link tải thường
  };
  function setSave(state, pct) {
    btnDl.dataset.state = state;
    btnDl.style.setProperty("--p", state === "loading" ? pct || 0 : 0);
    btnLabel.textContent = SAVE_TEXT[state];
    btnSize.textContent = state === "loading" ? Math.round((pct || 0) * 100) + "%" : state === "idle" ? fmtMB(P[cur].mb) : "";
  }
  async function share(j) {
    try {
      await navigator.share({ files: [j.file] });
      if (cur === j.i) setSave("idle");
    } catch (err) {
      // NotAllowedError: tải lâu quá nên iPhone cần thêm một lần bấm; AbortError: người dùng đóng bảng Chia sẻ
      if (cur === j.i) setSave(err && err.name === "NotAllowedError" ? "ready" : "idle");
    }
  }
  btnDl.addEventListener("click", (e) => {
    if (!saveToPhotos || !P[cur] || !P[cur].id) return;   // các máy khác: link tải bình thường
    const i = cur;
    if (job && job.i === i && job.failed) return;         // đã lỗi: để link tải file thường chạy
    e.preventDefault();
    if (job && job.i === i) { if (job.file) share(job); return; }
    if (job) job.ctrl.abort();
    const j = job = { i, ctrl: new AbortController(), file: null, failed: false };
    setSave("loading", 0);
    (async () => {
      try {
        const res = await fetch(rawUrl(P[i].id), { signal: j.ctrl.signal });
        if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
        const total = +res.headers.get("Content-Length") || P[i].mb * 1048576;
        const reader = res.body.getReader();
        const parts = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          got += value.length;
          if (cur === i && job === j) setSave("loading", Math.min(got / total, 1));
        }
        j.file = new File(parts, P[i].f, { type: "image/jpeg" });
        if (cur === i && job === j) share(j);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        j.failed = true;
        if (cur === i && job === j) setSave("error");
      }
    })();
  });

  function preload(i) {
    if (i >= 0 && i < N) new Image().src = "img/v/" + P[i].f;
  }

  function show(i) {
    i = Math.max(0, Math.min(N - 1, i));
    cur = i;
    const p = P[i];
    // ảnh lớn đã có trong bộ nhớ thì hiện luôn; chưa có thì hiện ảnh nhỏ trước rồi thay
    img.alt = "Ảnh " + (i + 1) + ", " + p.t;
    const big = new Image();
    big.src = "img/v/" + p.f;
    if (big.complete && big.naturalWidth) img.src = big.src;
    else {
      img.src = "img/t/" + p.f;
      big.onload = () => { if (cur === i) img.src = big.src; };
    }

    elCount.textContent = (i + 1) + " / " + N;
    elTime.textContent = (DAYS[p.d] ? DAYS[p.d] + " lúc " : "") + p.t;

    if (p.id) {
      btnDl.href = dlUrl(p.id);
      btnDrive.href = "https://drive.google.com/file/d/" + encodeURIComponent(p.id) + "/view";
      btnDl.removeAttribute("aria-disabled");
      btnDrive.removeAttribute("aria-disabled");
      if (saveToPhotos) {
        // chuyển sang ảnh khác thì bỏ lượt tải ảnh gốc của ảnh trước
        if (job && job.i !== i) { job.ctrl.abort(); job = null; }
        setSave(!job ? "idle" : job.failed ? "error" : job.file ? "idle" : "loading", 0);
      } else {
        btnLabel.textContent = "Tải ảnh gốc";
        btnSize.textContent = fmtMB(p.mb);
      }
    } else {
      btnDl.removeAttribute("href");
      btnDrive.removeAttribute("href");
      btnLabel.textContent = "Tải ảnh gốc";
      btnDl.setAttribute("aria-disabled", "true");
      btnDrive.setAttribute("aria-disabled", "true");
      btnSize.textContent = "chưa có link";
    }
    btnPrev.disabled = i === 0;
    btnNext.disabled = i === N - 1;
    preload(i + 1);
    preload(i - 1);
  }

  function open(i, mode) {
    if (lb.hidden) {
      lastFocus = document.activeElement;
      lb.hidden = false;
      lb.classList.remove("bare");
      document.documentElement.style.overflow = "hidden";
      btnClose.focus({ preventScroll: true });
    }
    show(i);
    const h = "#" + key(P[cur]);
    if (mode === "push") { history.pushState({ lb: 1 }, "", h); pushed = true; }
    else if (mode === "replace") history.replaceState(history.state, "", h);
  }

  function hide() {
    if (lb.hidden) return;
    lb.hidden = true;
    document.documentElement.style.overflow = "";
    pushed = false;
    if (job && !job.file) { job.ctrl.abort(); job = null; }
    const t = tiles[cur];
    if (t) {
      const r = t.getBoundingClientRect();
      if (r.bottom < 60 || r.top > innerHeight) t.scrollIntoView({ block: "center" });
      t.focus({ preventScroll: true });
    } else if (lastFocus) lastFocus.focus({ preventScroll: true });
  }

  function close() {
    if (pushed) { history.back(); return; }   // popstate sẽ gọi hide()
    history.replaceState(null, "", location.pathname + location.search);
    hide();
  }

  function step(d) {
    const j = cur + d;
    if (j < 0 || j >= N) return;
    open(j, "replace");
  }

  // Mở ảnh khi chạm vào ô trong lưới
  document.addEventListener("click", (e) => {
    const a = e.target.closest(".ph");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    open(+a.dataset.i, "push");
  });

  btnClose.addEventListener("click", close);
  // bỏ qua cú "click" mà một số máy phát ra ngay sau khi vuốt bắt đầu trên nút
  btnPrev.addEventListener("click", () => { if (Date.now() - lastSwipe > 400) step(-1); });
  btnNext.addEventListener("click", () => { if (Date.now() - lastSwipe > 400) step(1); });

  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    else if (e.key === "Tab") {
      // giữ focus trong khung xem ảnh
      const f = Array.from(lb.querySelectorAll("button:not([disabled]), a[href]")).filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // Vuốt trái/phải để chuyển ảnh, chạm nhẹ để ẩn/hiện nút
  // (trên điện thoại được bắt đầu vuốt ngay trên nút ‹ › vì hai nút nằm sát mép, đúng chỗ ngón tay hay đặt)
  let sx = null, sy = 0, dx = 0, horiz = false, lastSwipe = 0;
  const zoomed = () => window.visualViewport && window.visualViewport.scale > 1.01;
  stage.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || (e.pointerType === "mouse" && (e.button !== 0 || e.target.closest("button"))) || zoomed()) { sx = null; return; }
    sx = e.clientX; sy = e.clientY; dx = 0; horiz = false;
  });
  stage.addEventListener("pointermove", (e) => {
    if (sx === null || !e.isPrimary) return;
    dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (!horiz && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) horiz = true;
    if (horiz) {
      img.classList.add("dragging");
      const edge = (dx > 0 && cur === 0) || (dx < 0 && cur === N - 1);
      img.style.transform = "translateX(" + (edge ? dx / 3 : dx) + "px)";
    }
  });
  const endDrag = (e) => {
    if (sx === null) return;
    img.classList.remove("dragging");
    img.style.transform = "";
    const moved = Math.abs(dx);
    sx = null;
    if (e.type === "pointercancel") return;
    if (horiz && moved > 50) { lastSwipe = Date.now(); step(dx < 0 ? 1 : -1); }
    else if (moved < 6 && e.pointerType !== "mouse" && !e.target.closest("button")) lb.classList.toggle("bare");
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  // Nút Back trên điện thoại / trình duyệt
  window.addEventListener("popstate", () => {
    const i = byKey.get(decodeURIComponent(location.hash.slice(1)));
    if (i === undefined) hide();
    else { if (lb.hidden) pushed = false; open(i, "none"); }
  });

  // Mở link có sẵn #tên-ảnh
  const start = byKey.get(decodeURIComponent(location.hash.slice(1)));
  if (start !== undefined) open(start, "none");

  // Thanh chọn ngày: cuộn mượt, không thêm vào lịch sử, đánh dấu ngày đang xem
  const navLinks = Array.from(document.querySelectorAll(".daynav a"));
  navLinks.forEach((a) => a.addEventListener("click", (e) => {
    const target = document.getElementById(a.getAttribute("href").slice(1));
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({ block: "start" });
  }));
  if ("IntersectionObserver" in window && navLinks.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const slug = en.target.id.replace(/^ngay-/, "");
        navLinks.forEach((a) => a.setAttribute("aria-current", a.dataset.day === slug ? "true" : "false"));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    document.querySelectorAll(".day").forEach((s) => io.observe(s));
  }
})();
