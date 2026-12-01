(() => {
  "use strict";
  const P = window.PHOTOS || [];
  const DAYS = window.DAYS || {};
  const N = P.length;
  const $ = (s, el = document) => el.querySelector(s);

  const lb = $("#lb");
  const stage = $(".lb-stage", lb);
  const track = $(".lb-track", lb);
  let slides = Array.from(lb.querySelectorAll(".lb-slide"));   // luôn theo thứ tự [ảnh trước, đang xem, ảnh sau]
  const swipeHint = $(".lb-swipe-hint", lb);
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
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const GAP = 16;          // khe giữa hai ảnh khi trượt
  const SLIDE_MS = 260;

  let cur = -1;
  let pushed = false;      // lightbox mở bằng pushState: đóng thì history.back()
  let lastFocus = null;
  let animating = false;

  // ---------- Link ảnh gốc ----------
  // Link tải (bấm link): Drive trả file gốc. Drive chặn trang khác đọc link này bằng fetch,
  // nên nút Lưu vào Ảnh đọc bản gốc qua lh3 "=d" (cho phép CORS, đúng từng byte file gốc).
  const dlUrl = (id) => "https://drive.usercontent.google.com/download?id=" + encodeURIComponent(id) + "&export=download";
  const rawUrl = (id) => "https://lh3.googleusercontent.com/d/" + encodeURIComponent(id) + "=d";

  // ---------- Lưu vào Ảnh theo loại máy ----------
  // iPhone/iPad: tải ảnh gốc vào trang rồi mở bảng Chia sẻ, chọn "Lưu hình ảnh" là vào app Ảnh.
  // Android: tải ảnh gốc rồi ghi thẳng vào máy, ảnh hiện trong Thư viện (album Download).
  // Máy tính: link tải file như bình thường.
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const canShareFiles = (() => {
    try {
      return !!(navigator.share && navigator.canShare &&
        navigator.canShare({ files: [new File([new Blob(["x"])], "x.jpg", { type: "image/jpeg" })] }));
    } catch (e) { return false; }
  })();
  const saveMode = isIOS && canShareFiles ? "share" : isAndroid ? "download" : "";
  hint.textContent =
    saveMode === "share" ? "Bấm Lưu vào Ảnh, chờ tải xong rồi chọn Lưu hình ảnh. Ảnh gốc giữ nguyên chất lượng và ngày chụp." :
    saveMode === "download" ? "Bấm Lưu vào Ảnh, chờ tải xong là ảnh gốc có trong Thư viện ảnh của máy (album Download)." :
    isIOS ? "Trên iPhone, ảnh tải về nằm trong app Tệp, mục Tải về. Mở ảnh đó, bấm Chia sẻ rồi chọn Lưu hình ảnh để đưa vào app Ảnh." :
    "";

  let job = null;   // ảnh gốc của nút Lưu vào Ảnh: { i, ctrl, file, failed }
  const SAVE_TEXT = {
    idle: "Lưu vào Ảnh",
    loading: "Đang tải ảnh gốc",
    ready: "Bấm để lưu vào Ảnh",
    done: "Đã lưu vào máy",
    error: isIOS ? "Tải file gốc về app Tệp" : "Tải file gốc",   // không lấy được: nút thành link tải thường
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
  function saveFile(j) {
    const url = URL.createObjectURL(j.file);
    const a = document.createElement("a");
    a.href = url;
    a.download = P[j.i].f;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (cur === j.i) setSave("done");
  }
  const deliver = (j) => (saveMode === "share" ? share(j) : saveFile(j));

  btnDl.addEventListener("click", (e) => {
    if (!saveMode || !P[cur] || !P[cur].id) return;       // máy tính: link tải bình thường
    const i = cur;
    if (job && job.i === i && job.failed) return;         // đã lỗi: để link tải file thường chạy
    e.preventDefault();
    if (job && job.i === i) { if (job.file) deliver(job); return; }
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
        if (cur === i && job === j) deliver(j);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        j.failed = true;
        if (cur === i && job === j) setSave("error");
      }
    })();
  });

  // ---------- Băng chuyền ảnh ----------
  function place() {
    slides.forEach((s, k) => {
      s.style.transform = "translateX(calc(" + (k - 1) * 100 + "% + " + (k - 1) * GAP + "px))";
      s.setAttribute("aria-hidden", k === 1 ? "false" : "true");
    });
  }
  function fill(slide, idx) {
    const img = slide.firstElementChild;
    if (idx < 0 || idx >= N) {
      slide.hidden = true;
      slide.dataset.idx = "";
      img.removeAttribute("src");
      return;
    }
    slide.hidden = false;
    if (slide.dataset.idx === String(idx)) return;      // ảnh đã nằm sẵn trong khung này
    slide.dataset.idx = String(idx);
    const p = P[idx];
    img.alt = "Ảnh " + (idx + 1) + ", " + p.t;
    // ảnh lớn đã có trong bộ nhớ thì hiện luôn; chưa có thì hiện ảnh nhỏ trước rồi thay
    const big = new Image();
    big.src = "img/v/" + p.f;
    if (big.complete && big.naturalWidth) img.src = big.src;
    else {
      img.src = "img/t/" + p.f;
      big.onload = () => { if (slide.dataset.idx === String(idx)) img.src = big.src; };
    }
  }

  function show(i, dir) {
    i = Math.max(0, Math.min(N - 1, i));
    // trượt sang ảnh bên cạnh: xoay vòng 3 khung để ảnh đã hiện không phải tải lại
    if (dir === 1) slides.push(slides.shift());
    else if (dir === -1) slides.unshift(slides.pop());
    cur = i;
    fill(slides[1], i);
    fill(slides[0], i - 1);
    fill(slides[2], i + 1);
    place();

    const p = P[i];
    elCount.textContent = (i + 1) + " / " + N;
    elTime.textContent = (DAYS[p.d] ? DAYS[p.d] + " lúc " : "") + p.t;

    if (p.id) {
      btnDl.href = dlUrl(p.id);
      btnDrive.href = "https://drive.google.com/file/d/" + encodeURIComponent(p.id) + "/view";
      btnDl.removeAttribute("aria-disabled");
      btnDrive.removeAttribute("aria-disabled");
      if (saveMode) {
        // chuyển sang ảnh khác thì bỏ lượt tải ảnh gốc của ảnh trước
        if (job && job.i !== i) { job.ctrl.abort(); job = null; }
        setSave(!job ? "idle" : job.failed ? "error" : job.file ? (saveMode === "download" ? "done" : "idle") : "loading", 0);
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
  }

  function setTrack(x, animate) {
    track.style.transition = animate && !reduceMotion ? "transform " + SLIDE_MS + "ms cubic-bezier(.2,.75,.3,1)" : "none";
    track.style.transform = x ? "translateX(" + x + "px)" : "";
  }
  // d = 1: sang ảnh sau, -1: về ảnh trước, 0: trả về chỗ cũ
  function settle(d) {
    animating = true;
    setTrack(-d * (stage.clientWidth + GAP), true);
    setTimeout(() => {
      setTrack(0, false);
      if (d) open(cur + d, "replace", d);
      animating = false;
    }, reduceMotion ? 0 : SLIDE_MS + 10);
  }
  function go(d) {
    const j = cur + d;
    if (animating || drag || j < 0 || j >= N) return;
    settle(d);
  }

  function open(i, mode, dir) {
    if (lb.hidden) {
      lastFocus = document.activeElement;
      lb.hidden = false;
      lb.classList.remove("bare");
      document.documentElement.style.overflow = "hidden";
      btnClose.focus({ preventScroll: true });
      teachSwipe();
    }
    show(i, dir);
    const h = "#" + key(P[cur]);
    if (mode === "push") { history.pushState({ lb: 1 }, "", h); pushed = true; }
    else if (mode === "replace") history.replaceState(history.state, "", h);
  }

  function hide() {
    if (lb.hidden) return;
    lb.hidden = true;
    document.documentElement.style.overflow = "";
    pushed = false;
    drag = null;
    setTrack(0, false);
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

  // Lần đầu mở ảnh trên điện thoại: băng ảnh nhích nhẹ sang trái và hiện dòng gợi ý vuốt
  const isTouch = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
  let taught = false;
  function teachSwipe() {
    if (!isTouch || taught) return;
    try { if (sessionStorage.getItem("swipe-taught")) { taught = true; return; } sessionStorage.setItem("swipe-taught", "1"); } catch (e) { /* chế độ riêng tư */ }
    taught = true;
    swipeHint.classList.add("show");
    setTimeout(() => swipeHint.classList.remove("show"), 2600);
    if (reduceMotion) return;
    setTimeout(() => {
      if (drag || animating || cur >= N - 1) return;
      track.style.transition = "transform .35s ease-out";
      track.style.transform = "translateX(-56px)";
      setTimeout(() => { if (!drag && !animating) setTrack(0, true); }, 380);
    }, 450);
  }

  // ---------- Vuốt / kéo ----------
  let drag = null;       // { x0, y0, dx, axis, lastX, lastT, v }
  let lastSwipe = 0;
  const zoomed = () => window.visualViewport && window.visualViewport.scale > 1.01;

  function dragStart(x, y) {
    if (animating || zoomed()) return;
    const now = performance.now();
    drag = { x0: x, y0: y, t0: now, dx: 0, axis: null, lastX: x, lastT: now, v: 0 };
  }
  function dragMove(x, y) {
    const dx = x - drag.x0, dy = y - drag.y0;
    if (!drag.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (drag.axis !== "x") return;
    const now = performance.now();
    const dt = now - drag.lastT;
    if (dt > 0) drag.v = 0.7 * ((x - drag.lastX) / dt) + 0.3 * drag.v;
    drag.lastX = x;
    drag.lastT = now;
    drag.dx = dx;
    const atEdge = (dx > 0 && cur === 0) || (dx < 0 && cur === N - 1);
    setTrack(atEdge ? dx / 3 : dx, false);
  }
  function dragEnd() {
    const d0 = drag;
    drag = null;
    if (!d0 || d0.axis !== "x") return d0;
    // sang ảnh khi: kéo quá 20% bề ngang, hoặc búng nhanh (vuốt ngắn dưới 250ms, hoặc đang trượt nhanh cùng chiều)
    let d = 0;
    const dist = Math.abs(d0.dx);
    const quick = performance.now() - d0.t0 < 250 && dist > 30;
    const fast = Math.sign(d0.v) === Math.sign(d0.dx) && Math.abs(d0.v) > 0.35 && dist > 25;
    if (dist > stage.clientWidth * 0.2 || quick || fast) d = d0.dx < 0 ? 1 : -1;
    if ((d === 1 && cur === N - 1) || (d === -1 && cur === 0)) d = 0;
    if (d) lastSwipe = Date.now();
    settle(d);
    return d0;
  }
  function dragCancel() {
    if (!drag) return;
    const wasX = drag.axis === "x";
    drag = null;
    if (wasX) settle(0);
  }

  // Cảm ứng: dùng touch event để Safari trên iPhone không giành mất thao tác vuốt.
  // Hai ngón (phóng to) thì để trình duyệt tự xử lý.
  stage.addEventListener("touchstart", (e) => {
    if (e.touches.length > 1) { dragCancel(); return; }
    dragStart(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  stage.addEventListener("touchmove", (e) => {
    if (!drag || e.touches.length > 1) return;
    dragMove(e.touches[0].clientX, e.touches[0].clientY);
    e.preventDefault();   // không cho trang phía sau cuộn theo
  }, { passive: false });
  stage.addEventListener("touchend", (e) => {
    const d0 = dragEnd();
    // chạm nhẹ vào ảnh (không phải nút): ẩn/hiện các nút
    if (d0 && !d0.axis && !e.target.closest("button")) lb.classList.toggle("bare");
  });
  stage.addEventListener("touchcancel", dragCancel);

  // Chuột trên máy tính: kéo ảnh sang trái/phải
  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest("button")) return;
    dragStart(e.clientX, e.clientY);
  });
  window.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && drag) dragMove(e.clientX, e.clientY); });
  window.addEventListener("pointerup", (e) => { if (e.pointerType === "mouse" && drag) dragEnd(); });

  // ---------- Nút và phím ----------
  document.addEventListener("click", (e) => {
    const a = e.target.closest(".ph");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    open(+a.dataset.i, "push");
  });

  btnClose.addEventListener("click", close);
  // bỏ qua cú "click" mà một số máy phát ra ngay sau khi vuốt bắt đầu trên nút
  btnPrev.addEventListener("click", () => { if (Date.now() - lastSwipe > 400) go(-1); });
  btnNext.addEventListener("click", () => { if (Date.now() - lastSwipe > 400) go(1); });

  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === "Tab") {
      // giữ focus trong khung xem ảnh
      const f = Array.from(lb.querySelectorAll("button:not([disabled]), a[href]")).filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // Nút Back trên điện thoại / trình duyệt
  window.addEventListener("popstate", () => {
    const i = byKey.get(decodeURIComponent(location.hash.slice(1)));
    if (i === undefined) hide();
    else { if (lb.hidden) pushed = false; open(i, "none"); }
  });

  // Mở link có sẵn #tên-ảnh
  const start = byKey.get(decodeURIComponent(location.hash.slice(1)));
  if (start !== undefined) open(start, "none");

  // ---------- Thanh chọn ngày ----------
  // cuộn mượt, không thêm vào lịch sử, đánh dấu ngày đang xem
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
