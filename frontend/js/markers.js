/* 原图不重写，点位与文字保存在商品下。编辑和验货共用同一个 Canvas 坐标系。 */
(function (root) {
  "use strict";

  function open(options) {
    var editing = typeof options.save === "function";
    var url = options.url;
    var points = options.points.map(function (p) { return Object.assign({}, p); });
    var active = points.length ? (options.index || 0) : -1;
    var image = new Image();
    var ready = false;
    var dialog = document.createElement("dialog");
    dialog.className = "marker-dialog";
    dialog.setAttribute("aria-labelledby", "marker-title");
    dialog.innerHTML = '<header><h2 id="marker-title">' + (editing ? '标注瑕疵' : '查看实拍') +
      '</h2><button type="button" aria-label="关闭" data-marker-close>×</button></header>' +
      '<p class="marker-instructions">' + (editing ? '轻点图片添加标记，拖动圆点可以调整位置。每张图最多 3 处。' :
        (points.length ? '选择说明，查看对应位置。' : '卖家未在这张图上标注瑕疵。')) + '</p>' +
      '<div class="marker-stage"><canvas width="600" height="360" tabindex="0" aria-label="商品实拍和瑕疵位置"></canvas></div>' +
      '<div class="marker-feedback" role="status">正在加载实拍图…</div>' +
      '<div class="marker-items"></div>' +
      (editing ? '<div class="marker-actions"><button class="btn ghost sm" data-add-center>添加标记</button>' +
        '<button class="btn fill sm" data-save-marks>保存标注</button></div>' : "");
    document.body.appendChild(dialog);
    var canvas = dialog.querySelector("canvas");
    var ctx = canvas.getContext("2d");
    var list = dialog.querySelector(".marker-items");
    var feedback = dialog.querySelector(".marker-feedback");
    var add = dialog.querySelector("[data-add-center]");
    var save = dialog.querySelector("[data-save-marks]");
    var drag = null;
    var fit = 10000;
    var radius = 15;

    function clamp(n) { return Math.round(Math.max(0, Math.min(fit, n))); }
    function position(event) {
      var rect = canvas.getBoundingClientRect();
      return { x: clamp((event.clientX - rect.left) / rect.width * fit),
        y: clamp((event.clientY - rect.top) / rect.height * fit) };
    }
    function center(v, size) {
      var margin = Math.min(17, size / 2);
      return Math.min(size - margin, Math.max(margin, v));
    }
    function nearest(p) {
      var rect = canvas.getBoundingClientRect();
      var dist = 24, chosen = -1;
      points.forEach(function (mark, i) {
        var d = Math.hypot(p.x / fit * rect.width - center(mark.x / fit * rect.width, rect.width),
          p.y / fit * rect.height - center(mark.y / fit * rect.height, rect.height));
        if (d < dist) { chosen = i; dist = d; }
      });
      return chosen;
    }

    function paint() {
      if (!ready || !canvas.clientWidth) return;
      var w = canvas.clientWidth, h = canvas.clientHeight;
      var dpi = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(w * dpi);
      canvas.height = Math.round(h * dpi);
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      ctx.drawImage(image, 0, 0, w, h);
      points.forEach(function (p, i) {
        var x = p.x / fit * w, y = p.y / fit * h;
        var cx = center(x, w), cy = center(y, h);
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(cx, cy);
        ctx.strokeStyle = "#171716"; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, i === active ? radius : 12, 0, Math.PI * 2);
        ctx.fillStyle = i === active ? "#ffd43b" : "#fff";
        ctx.fill();
        ctx.strokeStyle = "#171716"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#171716";
        ctx.font = "bold 15px system-ui";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), cx, cy);
      });
    }

    function select(index) {
      active = index;
      Array.prototype.forEach.call(list.children, function (row, i) {
        row.classList.toggle("selected", index === i);
        row.querySelector("button").setAttribute("aria-pressed", String(index === i));
      });
      paint();
    }
    function renderRows() {
      list.replaceChildren();
      points.forEach(function (p, i) {
        var row = document.createElement("div");
        var badge = document.createElement("button");
        badge.type = "button";
        badge.className = "marker-index";
        badge.textContent = String(i + 1);
        badge.setAttribute("aria-label", "定位第 " + (i + 1) + " 处瑕疵");
        badge.onclick = function () { select(i); };
        row.appendChild(badge);
        if (editing) {
          var input = document.createElement("input");
          input.maxLength = 80;
          input.setAttribute("aria-label", "第 " + (i + 1) + " 处说明");
          input.placeholder = "如左侧有一道浅划痕";
          input.value = p.note;
          input.onfocus = function () { select(i); };
          input.oninput = function () { p.note = input.value; feedback.textContent = ""; };
          var remove = document.createElement("button");
          remove.textContent = "删除";
          remove.className = "marker-remove";
          remove.onclick = function () {
            points.splice(i, 1); active = Math.min(i, points.length - 1);
            feedback.textContent = ""; renderRows();
          };
          row.append(input, remove);
        } else {
          var note = document.createElement("button");
          note.className = "marker-description";
          note.textContent = p.note;
          note.onclick = function () { select(i); };
          row.appendChild(note);
        }
        list.appendChild(row);
      });
      if (add) add.disabled = !ready || points.length >= 3;
      select(active);
    }
    function insert(p) {
      if (!ready || !editing) return;
      if (points.length >= 3) { feedback.textContent = "每张图最多标 3 处，已有标记可以拖动或删除。"; return; }
      points.push({ imageUrl: url, x: p.x, y: p.y, note: "" });
      active = points.length - 1;
      feedback.textContent = "";
      renderRows();
    }

    canvas.addEventListener("pointerdown", function (event) {
      if (!ready || !event.isPrimary || event.button !== 0) return;
      var p = position(event), index = nearest(p);
      if (index < 0) { insert(p); return; }
      select(index);
      if (editing) {
        drag = event.pointerId;
        canvas.setPointerCapture(drag);
      }
    });
    canvas.addEventListener("pointermove", function (event) {
      if (drag !== event.pointerId || !points[active]) return;
      Object.assign(points[active], position(event)); paint();
    });
    canvas.addEventListener("lostpointercapture", function () { drag = null; });
    canvas.addEventListener("keydown", function (e) {
      if (!editing || active < 0) return;
      var change = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.key];
      if (!change) return;
      e.preventDefault();
      var p = points[active];
      p.x = clamp(p.x + change[0] * 100); p.y = clamp(p.y + change[1] * 100); paint();
    });
    if (editing) {
      canvas.style.touchAction = "none";
      save.disabled = true;
      add.onclick = function () { insert({ x: 5000, y: 5000 }); canvas.focus(); };
      save.onclick = function () {
        var empty = points.findIndex(function (p) { return !p.note.trim(); });
        if (empty >= 0) {
          feedback.textContent = "请填写第 " + (empty + 1) + " 处瑕疵的说明，或删除标记。";
          list.querySelectorAll("input")[empty].focus();
          return;
        }
        points.forEach(function (p) { p.note = p.note.trim(); });
        options.save(points);
        dialog.close();
      };
    }
    var observer = new ResizeObserver(paint);
    observer.observe(canvas);
    function close() { dialog.close(); }
    dialog.querySelector("[data-marker-close]").onclick = close;
    dialog.addEventListener("close", function () {
      observer.disconnect(); dialog.remove();
      window.removeEventListener("hashchange", close);
    });
    window.addEventListener("hashchange", close);
    dialog.showModal();
    renderRows();
    image.onload = function () {
      if (!dialog.isConnected) return;
      ready = true;
      canvas.style.aspectRatio = image.naturalWidth + " / " + image.naturalHeight;
      canvas.style.width = "min(100%, " + (40 * image.naturalWidth / image.naturalHeight) + "dvh)";
      feedback.textContent = "";
      if (save) save.disabled = false;
      renderRows();
    };
    image.onerror = function () { feedback.textContent = "图片暂时无法加载，请稍后重试。"; };
    image.src = url;
  }
  root.photoMarkers = { open: open };
})(window);
