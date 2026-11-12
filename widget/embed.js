/**
 * VidyaVision Interactive AI Chatbot Widget (ShikshaGPT-Style with Topic Carousel Dragbar)
 * Embed with a single script tag:
 * <script src="http://localhost:3000/widget/embed.js" data-api-base="http://localhost:3000"></script>
 */
(function () {
  "use strict";

  var currentScript =
    document.currentScript ||
    (function () {
      var scripts = document.getElementsByTagName("script");
      return scripts[scripts.length - 1];
    })();

  var API_BASE =
    currentScript.getAttribute("data-api-base") ||
    currentScript.src.replace(/\/widget\/embed\.js.*$/, "") ||
    window.location.origin;

  var PROMPT_DATA = {
    colleges: {
      all: [
        "What courses, durations, and eligibility are listed for GITAM Deemed to be University?",
        "What course fees and admission procedures are listed for Aditya University?",
        "What specializations are available at KL University?",
        "Which engineering colleges can I explore in Telangana?",
        "Tell me about GGU Rajahmundry"
      ],
      admissions: [
        "How can I get admission to KL University?",
        "What is the management quota admission process at SRM University, AP?",
        "What are the B.Tech admission requirements for NRI students?"
      ],
      fees: [
        "What course fees are listed for Aditya University?",
        "Show me the course-wise fee and duration details for GITAM Deemed to be University",
        "What is the B.Tech fee at KL University?"
      ],
      facility: [
        "What are the hostel facilities like at GITAM University?",
        "Does KL University provide campus Wi-Fi and research labs?",
        "What sports and transport facilities are available at Vignan University?"
      ],
      placements: [
        "Which top companies visit KL University for placements?",
        "What is the highest package offered at VIT-AP University?",
        "What is the average placement package at Amrita Vishwa Vidyapeetham?"
      ],
      cutoffs: [
        "Tell me about KL University admissions",
        "What are the admission requirements at Aditya University?",
        "Tell me about SRM University, AP"
      ],
      scholarships: [
        "What scholarships does GGU Rajahmundry offer?",
        "What need-based scholarships are available at Aditya University?",
        "Which VidyaVision colleges offer merit fee waivers?"
      ]
    },
    comparisons: {
      all: [
        "Which has better placements, KL University or VIT-AP University?",
        "Compare Aditya University and GGU Rajahmundry",
        "What is the fee difference between KL University and SRM University, AP?",
        "Which college has better facilities, GITAM University or Vignan University?"
      ]
    },
    topColleges: {
      all: [
        "B.Tech colleges in Guntur",
        "Private universities in Andhra Pradesh",
        "MBA colleges in Visakhapatnam",
        "Top B.Tech colleges in East Godavari"
      ]
    },
    exams: {
      all: [
        "When is AP EAPCET 2026 counselling starting?",
        "What is the exam pattern for AP EAPCET 2026?",
        "What is the JEE Main 2026 session 2 exam date?",
        "What is the eligibility for NEET UG 2026?"
      ]
    },
    courses: {
      all: [
        "What B.Tech specializations are listed at KL University?",
        "Which colleges offer MBA in Andhra Pradesh?",
        "Show the eligibility and duration for courses at GITAM Deemed to be University",
        "What courses and admission procedures are listed for Aditya University?"
      ]
    }
  };

  var SESSION_KEY = "vv_chat_session_id";

  function getSessionId() {
    try {
      var existing = window.localStorage.getItem(SESSION_KEY);
      if (existing) return existing;
      var fresh = "sess_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
      window.localStorage.setItem(SESSION_KEY, fresh);
      return fresh;
    } catch (e) {
      return "sess_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
    }
  }

  function escapeHtml(str) {
    var div = document.createElement("div");
    div.textContent = str || "";
    return div.innerHTML;
  }

  // Scraped knowledge-base text carries HTML entities ("&ndash;", "&amp;");
  // show the real character instead of the entity code.
  var ENTITIES = { "&ndash;": "–", "&mdash;": "—", "&nbsp;": " ", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lsquo;": "‘", "&rsquo;": "’", "&ldquo;": "“", "&rdquo;": "”" };

  function decodeEntities(str) {
    return String(str == null ? "" : str).replace(/&(?:ndash|mdash|nbsp|amp|quot|#39|lsquo|rsquo|ldquo|rdquo);/g, function (m) {
      return ENTITIES[m] || m;
    });
  }

  // Only allow http(s) URLs into href attributes. Without this, a
  // javascript: URL (or a value containing a stray quote) coming from
  // knowledge-base data could break out of the attribute or execute in the
  // page context.
  function safeHttpUrl(url, fallback) {
    try {
      var parsed = new URL(url, window.location.origin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (e) {}
    return fallback;
  }

  function renderInlineHtml(str) {
    var escaped = escapeHtml(decodeEntities(str));
    escaped = escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    escaped = escaped.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    // [label](url) links become anchors; park them so the bare-URL pass below
    // can't rewrite the href it just produced.
    var links = [];
    escaped = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (match, label, url) {
      links.push('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + " ↗</a>");
      return "\u0000LINK" + (links.length - 1) + "\u0000";
    });
    escaped = escaped.replace(
      /(https?:\/\/[^\s<"]+)/g,
      '<a href="$1" target="_blank" rel="noopener noreferrer">$1 ↗</a>'
    );
    escaped = escaped.replace(/\u0000LINK(\d+)\u0000/g, function (match, index) {
      return links[Number(index)] || "";
    });
    return keepFiguresTogether(escaped);
  }

  // Markdown-style pipe tables are rendered as real <table> markup: no charts,
  // and cell text stays at the chat's readable font size instead of shrinking.
  function isTableRow(line) {
    var t = (line || "").trim();
    if (!t || t.indexOf("|") === -1) return false;
    if (t.charAt(0) === "|") return true;
    return (t.match(/\|/g) || []).length >= 2;
  }

  function isSeparatorRow(line) {
    var t = (line || "").trim();
    if (t.indexOf("-") === -1) return false;
    return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(t);
  }

  function splitTableRow(line) {
    var t = (line || "").trim();
    if (t.charAt(0) === "|") t = t.slice(1);
    if (t.charAt(t.length - 1) === "|") t = t.slice(0, -1);
    return t.split("|").map(function (cell) {
      return cell.trim();
    });
  }

  function buildTableHtml(rows) {
    var clean = rows.filter(function (line) {
      return !isSeparatorRow(line);
    });
    if (!clean.length) return "";

    var headCells = splitTableRow(clean[0]);
    var html = '<div class="vv-table-wrap"><table class="vv-table' + (headCells.length > 3 ? ' vv-table-wide' : headCells.length === 2 ? ' vv-table-two' : '') + '"><thead><tr>';
    headCells.forEach(function (cell) {
      html += "<th>" + renderInlineHtml(cell) + "</th>";
    });
    html += "</tr></thead><tbody>";

    for (var i = 1; i < clean.length; i++) {
      var cells = splitTableRow(clean[i]);
      var isTotal = /^total\b/i.test(cells[0] || "");
      // Skip a "Total" row that has no figures in it.
      if (isTotal && !cells.slice(1).join("").trim()) continue;
      html += isTotal ? '<tr class="vv-table-total">' : "<tr>";
      for (var c = 0; c < headCells.length; c++) {
        html += "<td>" + renderInlineHtml(cells[c] || "") + "</td>";
      }
      html += "</tr>";
    }

    return html + "</tbody></table></div>";
  }

  function bulletLine(line) {
    return /^\s*[-*•]\s+(.*)$/.exec(line || "");
  }

  function numberedLine(line) {
    return /^\s*\d+[.)]\s+(.*)$/.exec(line || "");
  }

  function renderMessageHtml(text) {
    var lines = String(text || "").split("\n");
    var html = "";
    var buffer = [];

    function flushText() {
      if (!buffer.length) return;
      var joined = buffer.join("\n").trim();
      if (joined) html += renderInlineHtml(joined).replace(/\n/g, "<br>");
      buffer = [];
    }

    for (var i = 0; i < lines.length; i++) {
      if (isTableRow(lines[i])) {
        var rows = [];
        var j = i;
        while (j < lines.length && isTableRow(lines[j])) {
          rows.push(lines[j]);
          j++;
        }
        // A single stray line containing a pipe is prose, not a table.
        var dataRows = rows.filter(function (r) {
          return !isSeparatorRow(r);
        }).length;
        if (dataRows >= 2) {
          flushText();
          html += buildTableHtml(rows);
          i = j - 1;
          continue;
        }
      }

      // "- item" / "1. item" lines become real lists instead of plain lines.
      var listType = bulletLine(lines[i]) ? "ul" : numberedLine(lines[i]) ? "ol" : "";
      if (listType) {
        var items = [];
        var k = i;
        while (k < lines.length && (listType === "ul" ? bulletLine(lines[k]) : numberedLine(lines[k]))) {
          items.push("<li>" + renderInlineHtml((listType === "ul" ? bulletLine(lines[k]) : numberedLine(lines[k]))[1]) + "</li>");
          k++;
        }
        flushText();
        html += "<" + listType + ' class="vv-list">' + items.join("") + "</" + listType + ">";
        i = k - 1;
        continue;
      }

      buffer.push(lines[i]);
    }
    flushText();
    return html;
  }

  // Keep a fee range ("INR 1,50,000 – INR 2,75,000") on one line so a narrow
  // table column can't split a figure across rows.
  function keepFiguresTogether(html) {
    return html.replace(/(?:INR|Rs\.?)\s?[\d,]+\s?[–—-]\s?(?:INR\s?|Rs\.?\s?)?[\d,]+/g, function (match) {
      return match.replace(/ /g, "\u00a0");
    });
  }

  function injectStyles() {
    var style = document.createElement("style");
    style.textContent =
      "#vv-chat-root{position:fixed;bottom:20px;right:20px;z-index:2147483000;font-family:'Inter',Roboto,-apple-system,BlinkMacSystemFont,sans-serif}" +
      "#vv-chat-root *{box-sizing:border-box}" +
      "#vv-chat-bubble{width:52px;height:52px;border-radius:50%;background:linear-gradient(135deg,#ff6803,#223369);color:#fff;border:none;cursor:pointer;box-shadow:0 8px 22px rgba(34,51,105,0.3);display:flex;align-items:center;justify-content:center;transition:transform .2s ease,box-shadow .2s ease}" +
      "#vv-chat-bubble:hover{transform:scale(1.05)}" +
      "#vv-chat-bubble svg{width:26px;height:26px;z-index:1}" +
      "#vv-chat-badge{position:absolute;top:-4px;right:-4px;width:16px;height:16px;background:#ff6803;border:2px solid #fff;border-radius:50%}" +
      "#vv-chat-panel{display:none;flex-direction:column;position:fixed;bottom:88px;right:20px;width:480px;max-width:calc(100vw - 24px);height:min(640px,calc(100dvh - 104px));max-height:calc(100vh - 104px);background:#fff;border-radius:20px;box-shadow:0 16px 40px rgba(34,51,105,0.16);overflow:hidden;border:1px solid #e2e8f0;animation:vvSlideUp 0.35s cubic-bezier(0.16,1,0.3,1)}" +
      "@keyframes vvSlideUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}" +
      "#vv-chat-panel.vv-open{display:flex}" +

      /* Header */
      "#vv-chat-header{background:#223369;color:#fff;padding:16px 18px;display:flex;flex-direction:column;gap:8px}" +
      ".vv-header-top{display:flex;justify-content:space-between;align-items:center}" +
      ".vv-brand{display:flex;align-items:center;gap:10px}" +
      ".vv-avatar{width:36px;height:36px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;border:1px solid #e2e8f0;box-shadow:0 2px 8px rgba(34,51,105,0.12)}" +
      ".vv-avatar svg{width:25px;height:25px;display:block}" +
      ".vv-avatar .vv-logo-img{width:100%;height:100%;object-fit:cover;object-position:center;display:block;border-radius:50%;transform:translate(-2.4px,-1.5px)}" +
      ".vv-brand-text h2{font-size:18px;font-weight:800;color:#fff;margin:0 0 2px}" +
      ".vv-brand-text p{font-size:12px;color:#cbd5e1;margin:0}" +
      "#vv-header-actions{display:flex;align-items:center;gap:8px}" +
      ".vv-close-btn{background:rgba(255,255,255,0.1);color:#fff;border:none;width:32px;height:32px;border-radius:9px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s}" +
      ".vv-close-btn:hover{background:rgba(255,255,255,0.2)}" +
      ".vv-back-btn{background:rgba(255,255,255,0.1);color:#fff;border:none;width:32px;height:32px;border-radius:9px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s}" +
      ".vv-back-btn:hover{background:rgba(255,255,255,0.2)}" +

      /* Topic pills bar */
      ".vv-topic-bar{background:#fff;padding:12px 18px;border-bottom:1px solid #f1f5f9}" +
      ".vv-topic-pills{display:flex;flex-wrap:wrap;gap:7px}" +
      ".vv-topic-pill{background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:10px;padding:7px 12px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;transition:all .2s;flex:0 0 auto}" +
      ".vv-topic-pill.active,.vv-topic-pill:hover{background:#ff6803;color:#fff;border-color:#ff6803}" +
      ".vv-topic-pill:focus-visible,.vv-prompt-item:focus-visible,.vv-tab-item:focus-visible,.vv-form-back:focus-visible,.vv-submit-btn:focus-visible{outline:3px solid rgba(255,104,3,.35);outline-offset:2px}" +

      /* Messages area */
      "#vv-chat-messages{flex:1;min-height:0;overflow-y:auto;padding:14px 18px;background:#f8fafc;display:flex;flex-direction:column;gap:12px}" +

      /* Welcome / hero screen */
      ".vv-welcome{background:#fff;border-radius:14px;padding:18px;margin:0 0 18px 0}" +
      ".vv-welcome-compact .vv-welcome-inner{display:block}" +
      ".vv-welcome-inner{display:block}" +
      ".vv-welcome-content{flex:1}" +
      ".vv-welcome h1{font-size:20px;font-weight:800;color:#1e293b;margin:0 0 7px}" +
      ".vv-welcome h1 .vv-accent{color:#ff6803}" +
      ".vv-welcome-sub{font-size:14px;color:#64748b;line-height:1.5;margin:0 0 16px}" +
      ".vv-quick-title{font-size:13px;font-weight:700;color:#1e293b;text-transform:uppercase;letter-spacing:0.6px;margin:0 0 12px;display:flex;align-items:center;gap:6px}" +
      ".vv-quick-title svg{width:14px;height:14px;color:#ff6803}" +
      ".vv-prompts-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}" +
      ".vv-prompt-item{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:10px;font-size:13px;color:#1e293b;display:grid;grid-template-columns:28px minmax(0,1fr) 18px;gap:8px;align-items:center;min-height:76px;cursor:pointer;transition:all .2s;text-align:left}" +
      ".vv-prompt-item:hover{border-color:#ff6803;background:#f8fafc;transform:translateY(-1px)}" +
      ".vv-prompt-item:active,.vv-topic-pill:active,.vv-tab-item:active,.vv-submit-btn:active{transform:translateY(1px)}" +
      ".vv-prompt-icon{width:28px;height:28px;border-radius:7px;background:#fff3e0;color:#ff6803;display:block;flex-shrink:0}" +
      ".vv-prompt-item>span{min-width:0;line-height:1.35}" +
      ".vv-prompt-arrow{width:18px;height:18px;background:#f1f5f9;border-radius:50%;color:#64748b;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .2s}" +
      ".vv-prompt-item:hover .vv-prompt-arrow{background:#ff6803;color:#fff}" +

      /* Normal Messages */
      ".vv-msg{max-width:88%;padding:10px 13px;border-radius:14px;font-size:14px;line-height:1.55;word-wrap:break-word}" +
      ".vv-msg-bot{background:#fff;color:#1e293b;border-bottom-left-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,0.03);border:1px solid #f1f5f9}" +
      ".vv-msg-user{background:#223369;color:#fff;margin-left:auto;border-bottom-right-radius:4px}" +
      ".vv-msg-typing{background:#eef2ff;color:#6366f1;font-style:italic;display:flex;align-items:center;gap:6px}" +
      ".vv-msg-wide{max-width:100%;width:100%;padding:10px 9px}" +
      ".vv-list{margin:8px 0;padding-left:20px}" +
      ".vv-list li{margin:4px 0;padding-left:2px}" +

      /* Readable data tables inside replies */
      ".vv-table-wrap{width:100%;overflow-x:auto;margin:10px 0 4px;border:1px solid #e2e8f0;border-radius:12px;background:#fff}" +
      ".vv-table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.45;min-width:300px;table-layout:fixed}" +
      ".vv-table-wide{min-width:580px}" +
      ".vv-table th{background:#eef2f7;color:#0f172a;font-weight:700;text-align:left;padding:9px 10px;border-bottom:2px solid #cbd5e1;font-size:13px}" +
      ".vv-table td{padding:9px 10px;color:#1e293b;border-bottom:1px solid #eef2f7;vertical-align:top;overflow-wrap:anywhere}" +
      ".vv-table th:first-child,.vv-table td:first-child{width:32%;min-width:110px}" +
      ".vv-table-two th:first-child,.vv-table-two td:first-child{width:52%}" +
      ".vv-table tbody tr:nth-child(even){background:#f8fafc}" +
      ".vv-table tbody tr:last-child td{border-bottom:none}" +
      ".vv-table tbody tr.vv-table-total{background:#f1f5f9;font-weight:700}" +
      ".vv-table tbody tr.vv-table-total td{border-top:2px solid #cbd5e1;color:#0f172a}" +
      ".vv-typing-dots{display:flex;gap:4px}.vv-dot{width:6px;height:6px;background:#ff6803;border-radius:50%;animation:vvBlink 1.4s infinite ease-in-out}.vv-dot:nth-child(2){animation-delay:.2s}.vv-dot:nth-child(3){animation-delay:.4s}" +
      "@keyframes vvBlink{0%,80%,100%{opacity:0.3}40%{opacity:1}}" +

      /* Cards & Widgets inside conversation */
      ".vv-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px;margin:8px 0;box-shadow:0 4px 12px rgba(0,0,0,0.03)}" +
      ".vv-college-card{border-top:4px solid #ff6803}" +
      ".vv-card-title{font-weight:700;font-size:16.5px;color:#1e293b;margin:0 0 3px}" +
      ".vv-card-sub{font-size:13.5px;color:#64748b}" +
      ".vv-badges{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}" +
      ".vv-badge{background:#f1f5f9;color:#334155;font-size:12.5px;padding:4px 9px;border-radius:6px;font-weight:600}" +
      ".vv-badge-nirf{background:#fef3c7;color:#92400e}" +
      ".vv-badge-fee{background:#dcfce7;color:#166534}" +
      ".vv-badge-exam{background:#e0e7ff;color:#3730a3}" +
      ".vv-card-actions{display:flex;gap:6px;margin-top:10px}" +
      ".vv-btn-sm{flex:1;background:#223369;color:#fff;border:none;padding:9px 12px;border-radius:8px;font-size:13.5px;font-weight:600;cursor:pointer;text-align:center;text-decoration:none;display:inline-block;transition:background .2s}" +
      ".vv-btn-sm:hover{background:#1a2752}" +
      ".vv-btn-secondary{background:#f1f5f9;color:#1e293b;border:1px solid #cbd5e1}" +
      ".vv-btn-secondary:hover{background:#e2e8f0}" +

      /* Counselor callback form */
      "#vv-chat-root .vv-form-card{width:100%;max-width:100%;margin:8px 0;padding:16px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 4px 12px rgba(34,51,105,.06)}" +
      "#vv-chat-root .vv-form-title{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 8px;color:#1e293b;font-size:16px;line-height:1.35;font-weight:700}" +
      "#vv-chat-root .vv-form-back{flex:0 0 auto;padding:7px 10px;background:#fff;color:#223369;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:12px;line-height:1.2;font-weight:600;cursor:pointer;transition:background .2s,border-color .2s}" +
      "#vv-chat-root .vv-form-back:hover{background:#f1f5f9;border-color:#94a3b8}" +
      "#vv-chat-root .vv-form-description{margin:0 0 14px;color:#64748b;font-size:13px;line-height:1.5}" +
      "#vv-chat-root .vv-form-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}" +
      "#vv-chat-root .vv-field-group{min-width:0}" +
      "#vv-chat-root .vv-label{display:block;margin:0 0 6px;color:#334155;font-size:13px;line-height:1.35;font-weight:600}" +
      "#vv-chat-root .vv-input{display:block;width:100%;min-width:0;height:42px;padding:0 11px;background:#fff;color:#1e293b;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px;line-height:1.4;font-weight:400;outline:none;transition:border-color .2s,box-shadow .2s}" +
      "#vv-chat-root .vv-input::placeholder{color:#64748b;opacity:1}" +
      "#vv-chat-root .vv-input:focus{border-color:#ff6803;box-shadow:0 0 0 3px rgba(255,104,3,.14)}" +
      "#vv-chat-root .vv-submit-btn{width:100%;min-height:44px;margin-top:14px;padding:10px 16px;background:#ff6803;color:#fff;border:0;border-radius:9px;font-family:inherit;font-size:14px;line-height:1.2;font-weight:700;cursor:pointer;transition:background .2s,transform .15s}" +
      "#vv-chat-root .vv-submit-btn:hover{background:#e55e00}" +

      /* Footer input bar */
      "#vv-chat-footer{background:#fff;padding:12px 18px 14px;border-top:1px solid #f1f5f9}" +
      "#vv-chat-inputbar{display:flex;align-items:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:5px 10px;transition:border-color .2s}" +
      "#vv-chat-inputbar:focus-within{border-color:#ff6803}" +
      "#vv-chat-input{flex:1;border:none;background:transparent;padding:7px 0;font-size:14px;outline:none;resize:none;max-height:72px;font-family:inherit;color:#1e293b}" +
      "#vv-chat-send{background:#ff6803;color:#fff;border:none;border-radius:50%;width:34px;height:34px;cursor:pointer;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all .2s}" +
      "#vv-chat-send:hover{background:#e55e00}" +
      "#vv-chat-send:disabled{opacity:.4;cursor:not-allowed}" +
      ".vv-disclaimer{font-size:11.5px;color:#94a3b8;text-align:center;margin-top:8px}" +
      /* Suggestion / follow-up pills */ +
      ".vv-interested-pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}" +
      ".vv-tab-item{background:#fff;border:1px solid #e2e8f0;color:#223369;padding:8px 16px;border-radius:22px;font-size:13px;font-weight:600;cursor:pointer;transition:all .2s ease;white-space:nowrap}" +
      ".vv-tab-item:hover{background:#ff6803;color:#fff;border-color:#ff6803;transform:translateY(-1px);box-shadow:0 4px 10px rgba(255,104,3,0.25)}" +

      "@media (max-width:480px){#vv-chat-root{right:12px;bottom:12px}#vv-chat-panel{right:10px;left:10px;width:auto;bottom:72px;height:min(620px,calc(100dvh - 84px));max-height:calc(100vh - 84px);border-radius:18px}#vv-chat-bubble{width:48px;height:48px}#vv-chat-header{padding:13px 14px;gap:7px}.vv-topic-bar{padding:10px 12px}.vv-topic-pills{gap:6px}.vv-topic-pill{padding:6px 9px;font-size:12px}#vv-chat-messages{padding:12px}.vv-welcome{padding:16px}.vv-welcome-compact{padding:16px}.vv-prompts-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.vv-prompt-item{grid-template-columns:24px minmax(0,1fr) 18px;gap:6px;padding:8px;min-height:72px;font-size:12px}.vv-prompt-icon{width:24px;height:24px}.vv-prompt-arrow{width:18px;height:18px}#vv-chat-footer{padding:10px 12px 12px}#vv-chat-root .vv-form-card{padding:14px}#vv-chat-root .vv-form-fields{grid-template-columns:minmax(0,1fr);gap:10px}#vv-chat-root .vv-form-title{font-size:15px}}";
    document.head.appendChild(style);
  }

  function buildDom() {
    var root = document.createElement("div");
    root.id = "vv-chat-root";

    var bubbleIcon =
      '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>';
    var logoMark =
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<g fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round">' +
      '<path d="M32 2.5v4"/><path d="M23.5 5.5l2 3.4"/><path d="M40.5 5.5l-2 3.4"/>' +
      '<path d="M17 10.5l3 2.8"/><path d="M47 10.5l-3 2.8"/>' +
      '</g>' +
      '<circle cx="32" cy="14" r="4.2" fill="#fff"/>' +
      '<path d="M7 27 L19 50 L32 24 L45 50 L57 27" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>' +
      '</svg>';
    var closeIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"></path></svg>';
    var backIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"></path></svg>';
    var sendIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"></path></svg>';

    root.innerHTML =
      '<button id="vv-chat-bubble" aria-label="Open VidyaVisionGPT" aria-expanded="false" aria-controls="vv-chat-panel">' +
      bubbleIcon +
      '<span id="vv-chat-badge"></span>' +
      '</button>' +
      '<section id="vv-chat-panel" role="dialog" aria-modal="true" aria-label="VidyaVisionGPT">' +
      '<header id="vv-chat-header">' +
      '<div class="vv-header-top">' +
      '<div class="vv-brand">' +
      '<div class="vv-avatar">' + logoMark + '</div>' +
      '<div class="vv-brand-text">' +
      '<h2>VidyaVisionGPT</h2>' +
      '<p>Your Higher Education Assistant</p>' +
      '</div></div>' +
      '<div id="vv-header-actions">' +
      '<button class="vv-back-btn" id="vv-chat-back" type="button" aria-label="Back to topics" title="Back to topics" style="display:none;">' + backIcon + '</button>' +
      '<button class="vv-close-btn" id="vv-chat-close" type="button" aria-label="Close chat" title="Close">' + closeIcon + '</button>' +
      '</div></div>' +
      '<div class="vv-topic-bar">' +
      '<div class="vv-topic-pills" id="vv-topic-pills">' +
      '<button class="vv-topic-pill active" data-index="0">Colleges</button>' +
      '<button class="vv-topic-pill" data-index="1">Exams</button>' +
      '<button class="vv-topic-pill" data-index="2">Compare</button>' +
      '<button class="vv-topic-pill" data-index="3">Top Colleges</button>' +
      '<button class="vv-topic-pill" data-index="4">Courses</button>' +
      '<button class="vv-topic-pill" data-index="5">Counselling</button>' +
      '</div>' +
      '</div>' +
      '</header>' +

      '<div id="vv-chat-messages"></div>' +

      '<div id="vv-chat-footer">' +
      '<div id="vv-chat-inputbar">' +
      '<textarea id="vv-chat-input" rows="1" placeholder="Ask your query about a college here..."></textarea>' +
      '<button id="vv-chat-send" aria-label="Send">' + sendIcon + '</button>' +
      '</div>' +
      '<div class="vv-disclaimer">VidyaVisionGPT is experimental & accuracy might vary</div>' +
      '</div></section>';

    document.body.appendChild(root);

    // If the real logo file exists (widget/logo.png), use it in the header
    // avatar; otherwise keep the inline SVG mark.
    var avatar = root.querySelector(".vv-avatar");
    if (avatar) {
      var probe = new Image();
      probe.onload = function () {
        var svg = avatar.querySelector("svg");
        if (svg) {
          probe.className = "vv-logo-img";
          probe.alt = "VidyaVision";
          avatar.classList.add("vv-avatar-logo");
          svg.parentNode.replaceChild(probe, svg);
        }
      };
      probe.src = "/widget/logo.png";
    }

    return root;
  }

  function init() {
    injectStyles();
    var root = buildDom();
    var bubble = root.querySelector("#vv-chat-bubble");
    var panel = root.querySelector("#vv-chat-panel");
    var closeBtn = root.querySelector("#vv-chat-close");
    var backBtn = root.querySelector("#vv-chat-back");
    var messagesEl = root.querySelector("#vv-chat-messages");
    var topicPillsEl = root.querySelector("#vv-topic-pills");
    var input = root.querySelector("#vv-chat-input");
    var sendBtn = root.querySelector("#vv-chat-send");
    var sessionId = getSessionId();
    var sending = false;
    var opened = false;
    var chatStarted = false;

    function appendMessage(text, sender) {
      var el = document.createElement("div");
      el.className = "vv-msg " + (sender === "user" ? "vv-msg-user" : "vv-msg-bot");
      el.innerHTML = renderMessageHtml(text);
      if (el.querySelector(".vv-table-wrap")) el.classList.add("vv-msg-wide");
      messagesEl.appendChild(el);
      return el;
    }

    function showMessageAtTop(message) {
      if (!message) return;
      var messagesTop = messagesEl.getBoundingClientRect().top;
      var messageTop = message.getBoundingClientRect().top;
      messagesEl.scrollTo({
        top: messagesEl.scrollTop + messageTop - messagesTop - 14,
        behavior: "smooth"
      });
    }

    function showTyping() {
      var el = document.createElement("div");
      el.className = "vv-msg vv-msg-bot vv-msg-typing";
      el.id = "vv-chat-typing";
      el.innerHTML = '<span>VidyaVision AI is thinking</span><div class="vv-typing-dots"><div class="vv-dot"></div><div class="vv-dot"></div><div class="vv-dot"></div></div>';
      messagesEl.appendChild(el);
    }

    function hideTyping() {
      var el = document.getElementById("vv-chat-typing");
      if (el) el.remove();
    }

    function resizeInput() {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 80) + "px";
    }

    function renderCollegeCard(cardData) {
      var card = document.createElement("div");
      card.className = "vv-card vv-college-card";
      card.innerHTML =
        '<div class="vv-card-header">' +
        '<div><h4 class="vv-card-title">' + escapeHtml(cardData.name) + '</h4>' +
        '<span class="vv-card-sub">' + escapeHtml(cardData.location || "India") + '</span></div>' +
        '</div>' +
        '<div class="vv-badges">' +
        (cardData.type ? '<span class="vv-badge">' + escapeHtml(cardData.type) + '</span>' : '') +
        (cardData.established ? '<span class="vv-badge">Est. ' + escapeHtml(String(cardData.established)) + '</span>' : '') +
        (cardData.coEdStatus ? '<span class="vv-badge">' + escapeHtml(cardData.coEdStatus) + '</span>' : '') +
        (cardData.minorityStatus ? '<span class="vv-badge">' + escapeHtml(cardData.minorityStatus) + '</span>' : '') +
        (cardData.recognition && cardData.recognition.length ? '<span class="vv-badge">' + escapeHtml(cardData.recognition.join(", ")) + '</span>' : '') +
        (cardData.courses && cardData.courses.length ? '<span class="vv-badge vv-badge-exam">' + escapeHtml(cardData.courses.join(", ")) + '</span>' : '') +
        '</div>' +
        (cardData.scholarships ? '<div style="margin:9px 0;font-size:14.5px;color:#334155;line-height:1.5"><strong>Scholarships:</strong> ' + escapeHtml(decodeEntities(cardData.scholarships.slice(0, 500))) + (cardData.scholarships.length > 500 ? "…" : "") + '</div>' : '') +
        (cardData.placements ? '<div style="margin:9px 0;font-size:14.5px;color:#334155;line-height:1.5"><strong>Placements:</strong> ' + escapeHtml(decodeEntities(cardData.placements.slice(0, 500))) + (cardData.placements.length > 500 ? "…" : "") + '</div>' : '') +
        '<div class="vv-card-actions">' +
        '<a class="vv-btn-sm" href="' + escapeHtml(safeHttpUrl(cardData.applyUrl, "https://www.vidyavision.com")) + '" target="_blank" rel="noopener">View Details ↗</a>' +
        '<button class="vv-btn-sm vv-btn-secondary vv-predict-trigger">Check Cutoff</button>' +
        '</div>';

      card.querySelector(".vv-predict-trigger").addEventListener("click", function () {
        sendMessage("What are the cutoff rank and admission details for " + cardData.name + "?");
      });

      messagesEl.appendChild(card);
    }

    function renderExamAlertCard(cardData) {
      cardData = cardData || {};
      var card = document.createElement("div");
      card.className = "vv-card";
      card.innerHTML =
        '<h4 class="vv-card-title">' + escapeHtml(cardData.title || "Exam Alert") + '</h4>' +
        '<p class="vv-card-sub">' + escapeHtml(cardData.summary || cardData.date || "") + '</p>' +
        (cardData.url
          ? '<div class="vv-card-actions"><a class="vv-btn-sm" href="' + escapeHtml(safeHttpUrl(cardData.url, "https://www.vidyavision.com")) + '" target="_blank" rel="noopener">View Details ↗</a></div>'
          : "");
      messagesEl.appendChild(card);
    }

    function renderSuggestions(suggestions) {
      var sugWrap = document.createElement("div");
      sugWrap.className = "vv-interested-pills";
      sugWrap.style.marginTop = "8px";
      suggestions.forEach(function (s) {
        var btn = document.createElement("button");
        btn.className = "vv-tab-item";
        btn.textContent = s;
        btn.addEventListener("click", function () { sendMessage(s); });
        sugWrap.appendChild(btn);
      });
      messagesEl.appendChild(sugWrap);
    }

    function renderCompare(payload) {
      var colleges = (payload && payload.colleges) || [];
      var fields = (payload && payload.fields) || [];
      var card = document.createElement("div");
      card.className = "vv-card vv-college-card";
      if (colleges.length < 2) {
        card.innerHTML = '<h4 class="vv-card-title">Compare</h4><p class="vv-card-sub">Name two VidyaVision colleges to compare.</p>';
        messagesEl.appendChild(card);
        return;
      }
      var html = '<h4 class="vv-card-title">' + escapeHtml(colleges[0].name) + ' vs ' + escapeHtml(colleges[1].name) + '</h4><div style="overflow-x:auto"><table style="width:100%;font-size:14px;border-collapse:collapse"><tr><th align="left"></th><th align="left">' + escapeHtml(colleges[0].name) + '</th><th align="left">' + escapeHtml(colleges[1].name) + '</th></tr>';
      fields.forEach(function (f) {
        html += '<tr><td>' + escapeHtml(f.label) + '</td><td>' + escapeHtml(String(colleges[0][f.key] || "—")) + '</td><td>' + escapeHtml(String(colleges[1][f.key] || "—")) + '</td></tr>';
      });
      html += '<tr><td>Fees</td><td colspan="2"><span class="vv-card-sub">Not in VidyaVision data — see profiles below</span></td></tr>';
      html += '<tr><td>Profile</td><td><a class="vv-btn-sm" href="' + escapeHtml(safeHttpUrl(colleges[0].applyUrl, "https://www.vidyavision.com")) + '" target="_blank" rel="noopener">View ↗</a></td><td><a class="vv-btn-sm" href="' + escapeHtml(safeHttpUrl(colleges[1].applyUrl, "https://www.vidyavision.com")) + '" target="_blank" rel="noopener">View ↗</a></td></tr>';
      card.innerHTML = html + '</table></div>';
      messagesEl.appendChild(card);
    }

    function renderTopColleges(payload) {
      var colleges = (payload && payload.colleges) || [];
      var card = document.createElement("div");
      card.className = "vv-card";
      var html = '<h4 class="vv-card-title">' + escapeHtml(payload && payload.title || "Colleges to explore") + (payload && payload.course ? ' for ' + escapeHtml(payload.course) : '') + (payload && payload.location ? ' near ' + escapeHtml(payload.location) : '') + '</h4><p class="vv-card-sub">' + (payload && payload.title === "Similar colleges" ? "Other colleges offering this course." : "Explore list from VidyaVision, not a ranking.") + '</p>';
      colleges.forEach(function (c) {
        var badges = [];
        if (c.type) badges.push(escapeHtml(c.type));
        if (c.established) badges.push("Est. " + escapeHtml(String(c.established)));
        if (c.coEdStatus) badges.push(escapeHtml(c.coEdStatus));
        if (c.minorityStatus) badges.push(escapeHtml(c.minorityStatus));
        if (c.recognition && c.recognition.length) badges.push(escapeHtml(c.recognition.join(", ")));
        html += '<div style="padding:10px 0;border-top:1px solid #f1f5f9"><strong style="font-size:15px">' + escapeHtml(c.name) + '</strong><br><span class="vv-card-sub">' + escapeHtml(c.location || "") + (badges.length ? " · " + badges.join(" · ") : "") + '</span>' +
          (c.specializations && c.specializations.length ? '<br><span class="vv-card-sub">Branches: ' + escapeHtml(c.specializations.join(", ")) + '</span>' : '') +
          (c.courses && c.courses.length ? '<br><span class="vv-card-sub">Courses: ' + escapeHtml(c.courses.slice(0, 6).join(", ")) + (c.courses.length > 6 ? " +"+ (c.courses.length - 6) + " more" : "") + '</span>' : '') +
          (c.fees ? '<br><span class="vv-card-sub" style="color:#166534"><strong>Fees:</strong> ' + escapeHtml(decodeEntities(c.fees.slice(0, 200))) + (c.fees.length > 200 ? "…" : "") + '</span>' : '') +
          '<br><a class="vv-btn-sm" style="margin-top:8px" href="' + escapeHtml(safeHttpUrl(c.applyUrl, "https://www.vidyavision.com")) + '" target="_blank" rel="noopener">View Details ↗</a></div>';
      });
      card.innerHTML = html;
      messagesEl.appendChild(card);
    }

    function renderLeadFormCard(titleText) {
      var existingForm = messagesEl.querySelector(".vv-form-card");
      if (existingForm) {
        return;
      }

      var card = document.createElement("div");
      card.className = "vv-form-card";
      card.innerHTML =
        '<div class="vv-form-title"><span>' + escapeHtml(titleText || "Request a counselor callback") + '</span><button class="vv-form-back" type="button">Back to chat</button></div>' +
        '<p class="vv-form-description">Share your details to get personalized admission guidance from VidyaVision.</p>' +
        '<div class="vv-form-fields">' +
        '<div class="vv-field-group"><label class="vv-label" for="vv-lead-name">Full name</label><input type="text" class="vv-input" id="vv-lead-name" name="name" autocomplete="name" placeholder="Enter your name" required></div>' +
        '<div class="vv-field-group"><label class="vv-label" for="vv-lead-phone">Mobile number</label><input type="tel" class="vv-input" id="vv-lead-phone" name="phone" autocomplete="tel" placeholder="Enter your mobile number" required></div>' +
        '<div class="vv-field-group"><label class="vv-label" for="vv-lead-email">Email address (optional)</label><input type="email" class="vv-input" id="vv-lead-email" name="email" autocomplete="email" placeholder="Enter your email address"></div>' +
        '<div class="vv-field-group"><label class="vv-label" for="vv-lead-interest">Course or interest</label><input type="text" class="vv-input" id="vv-lead-interest" name="interest" placeholder="Enter a course or area of interest"></div>' +
        '</div>' +
        '<button class="vv-submit-btn" id="vv-lead-submit" type="button">Request free callback</button>';

      card.querySelector(".vv-form-back").addEventListener("click", function (event) {
        event.stopPropagation();
        card.remove();
        if (!messagesEl.children.length) {
          renderWelcomeScreen();
        } else {
          input.focus();
        }
      });

      card.querySelector("#vv-lead-submit").addEventListener("click", function () {
        var name = card.querySelector("#vv-lead-name").value.trim();
        var phone = card.querySelector("#vv-lead-phone").value.trim();
        var email = card.querySelector("#vv-lead-email").value.trim();
        var interest = card.querySelector("#vv-lead-interest").value.trim();

        if (!name || !phone) {
          alert("Please enter your name and phone number!");
          return;
        }
        var msg = "My name is " + name + ", phone: " + phone + (email ? ", email: " + email : "") + ". I am interested in: " + (interest || "General admission guidance") + ". Please connect me with a counselor.";
        sendMessage(msg);
      });

      messagesEl.appendChild(card);
      showMessageAtTop(card);
    }

    function renderWelcomeScreen(topicKey) {
      messagesEl.innerHTML = "";
      chatStarted = false;

      var isCollegeTopic = !topicKey || topicKey === "colleges";
      var topicQueries = (PROMPT_DATA.colleges && PROMPT_DATA.colleges.all) || [];
      var iconKey = "colleges";
      if (topicKey) {
        switch (topicKey) {
          case "colleges":
            topicQueries = (PROMPT_DATA.colleges && PROMPT_DATA.colleges.all) || [];
            iconKey = "colleges";
            break;
          case "exams":
            topicQueries = (PROMPT_DATA.exams && PROMPT_DATA.exams.all) || [];
            iconKey = "exams";
            break;
          case "comparisons":
            topicQueries = (PROMPT_DATA.comparisons && PROMPT_DATA.comparisons.all) || [];
            iconKey = "colleges";
            break;
          case "topColleges":
            topicQueries = (PROMPT_DATA.topColleges && PROMPT_DATA.topColleges.all) || [];
            iconKey = "colleges";
            break;
          case "courses":
            topicQueries = (PROMPT_DATA.courses && PROMPT_DATA.courses.all) || [];
            iconKey = "courses";
            break;
          case "counselling":
            topicQueries = ["Get free admission counselling", "Ask about management quota", "Ask about NRI quota admission", "Check cutoff ranks"];
            iconKey = "counselling";
            break;
        }
      }

      var arrowSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"></path></svg>';

      var icons = {
        colleges: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h2M13 10h2M9 14h2M13 14h2M9 18h2M13 18h2"></path></svg>',
        fees: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" stroke="currentColor"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
        placements: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7H4z"/></svg>',
        exams: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0-2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1"></rect><path d="M9 12h6M9 16h6"></path></svg>',
        courses: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 10v6M2 10l10-5 10 5-10 5z"></path><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
        counselling: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>'
      };

      var wrap = document.createElement("div");
      wrap.className = "vv-welcome" + (isCollegeTopic ? "" : " vv-welcome-compact");

      var inner = document.createElement("div");
      inner.className = "vv-welcome-inner";

      var contentEl = document.createElement("div");
      contentEl.className = "vv-welcome-content";

      contentEl.innerHTML =
        (isCollegeTopic
          ? '<h1>Explore Colleges with <span class="vv-accent">VidyaVisionGPT</span></h1>' +
            '<p class="vv-welcome-sub">Get quick, accurate information on admissions, fees, placements, cutoffs and more.</p>'
          : "") +
        '<h3 class="vv-quick-title"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M12 1v7M12 21v7M1 12h7M21 12h7"></path></svg>Quick Queries</h3>' +
        '<div class="vv-prompts-list" id="vv-prompts-list"></div>';

      var promptList = contentEl.querySelector("#vv-prompts-list");
      var queries = topicQueries;
      queries.forEach(function(q) {
        var item = document.createElement("button");
        item.className = "vv-prompt-item";
        item.setAttribute("data-query", escapeHtml(q));
        item.innerHTML = icons[iconKey] + '<span>' + escapeHtml(q) + '</span>' +
          '<div class="vv-prompt-arrow">' + arrowSvg + '</div>';
        item.addEventListener("click", function(e) {
          e.preventDefault();
          e.stopPropagation();
          opened = true;
          panel.classList.add("vv-open");
          if (bubble) bubble.setAttribute("aria-expanded", "true");
          sendMessage(q);
        });
        promptList.appendChild(item);
      });

      inner.appendChild(contentEl);
      wrap.appendChild(inner);
      messagesEl.appendChild(wrap);
    }

    async function sendMessage(overrideText) {
      var text = (typeof overrideText === "string" ? overrideText : input.value).trim();
      if (!text || sending) return;

      opened = true;
      panel.classList.add("vv-open");
      if (bubble) bubble.setAttribute("aria-expanded", "true");

      // Clear welcome screen before first real message
      if (messagesEl.querySelector(".vv-welcome")) {
        messagesEl.innerHTML = "";
      }
      chatStarted = true;

      // Show back button when in chat
      backBtn.style.display = "flex";

      var userMessage = appendMessage(text, "user");
      showMessageAtTop(userMessage);
      input.value = "";
      resizeInput();
      sending = true;
      sendBtn.disabled = true;
      showTyping();

      try {
        var res = await fetch(API_BASE + "/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: sessionId, message: text })
        });
        var data = await res.json();
        hideTyping();

        if (!res.ok) {
          appendMessage(data.error || "Something went wrong. Please try again.", "bot");
        } else {
          if (data.reply) appendMessage(data.reply, "bot");

          if (Array.isArray(data.cards)) {
            data.cards.forEach(function (c) {
              if (c.type === "college") renderCollegeCard(c.data);
              if (c.type === "leadForm") renderLeadFormCard(c.data ? c.data.title : "");
              if (c.type === "examAlert") renderExamAlertCard(c.data);
              if (c.type === "compare") renderCompare(c.data);
              if (c.type === "top-colleges") renderTopColleges(c.data);
            });
          }

          if (Array.isArray(data.suggestions) && data.suggestions.length) {
            renderSuggestions(data.suggestions);
          }
        }
      } catch (e) {
        hideTyping();
        appendMessage("Connection issue. Please verify server status.", "bot");
      } finally {
        sending = false;
        sendBtn.disabled = false;
        input.focus();
      }
    }

    if (bubble) {
      bubble.addEventListener("click", function () {
        opened = !opened;
        panel.classList.toggle("vv-open", opened);
        bubble.setAttribute("aria-expanded", String(opened));
        if (opened && (!chatStarted || messagesEl.children.length === 0)) {
          renderWelcomeScreen();
        }
        if (opened) input.focus();
      });
    }

    // Back to topics button
    backBtn.addEventListener("click", function () {
      chatStarted = false;
      messagesEl.innerHTML = "";
      backBtn.style.display = "none";
      renderWelcomeScreen();
    });

    closeBtn.addEventListener("click", function () {
      opened = false;
      panel.classList.remove("vv-open");
      if (bubble) {
        bubble.setAttribute("aria-expanded", "false");
        bubble.focus();
      }
    });

    // Topic pill click handlers - switch topics and show welcome screen
    topicPillsEl.querySelectorAll(".vv-topic-pill").forEach(function(pill) {
      pill.addEventListener("click", function() {
        var index = parseInt(pill.getAttribute("data-index"), 10);
        var key = ["colleges", "exams", "comparisons", "topColleges", "courses", "counselling"][index];
        topicPillsEl.querySelectorAll(".vv-topic-pill").forEach(function(p) {
          p.classList.remove("active");
          p.style.background = "";
          p.style.color = "";
          p.style.borderColor = "";
        });
        pill.classList.add("active");
        pill.style.background = "#ff6803";
        pill.style.color = "#fff";
        pill.style.borderColor = "#ff6803";
        // Switch topic: reset chat and show welcome screen with this topic's queries
        chatStarted = false;
        messagesEl.innerHTML = "";
        renderWelcomeScreen(key);
      });
    });

    function renderPromptListForKey(key) {
      var listEl = document.getElementById("vv-prompts-list");
      if (!listEl) return;
      listEl.innerHTML = "";
      var queries = [];
      var iconKey = "colleges";
      switch (key) {
        case "colleges":
          queries = PROMPT_DATA.colleges && PROMPT_DATA.colleges.all;
          iconKey = "colleges";
          break;
        case "exams":
          queries = PROMPT_DATA.exams && PROMPT_DATA.exams.all;
          iconKey = "exams";
          break;
        case "comparisons":
          queries = PROMPT_DATA.comparisons && PROMPT_DATA.comparisons.all;
          iconKey = "colleges";
          break;
        case "topColleges":
          queries = PROMPT_DATA.topColleges && PROMPT_DATA.topColleges.all;
          iconKey = "colleges";
          break;
        case "courses":
          queries = PROMPT_DATA.courses && PROMPT_DATA.courses.all;
          iconKey = "courses";
          break;
        case "counselling":
          queries = ["Get free admission counselling", "Ask about management quota", "Ask about NRI quota admission", "Check cutoff ranks"];
          iconKey = "counselling";
          break;
      }
      var icons = {
        colleges: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h2M13 10h2M9 14h2M13 14h2M9 18h2M13 18h2"></path></svg>',
        exams: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0-2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1"></rect><path d="M9 12h6M9 16h6"></path></svg>',
        courses: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 10v6M2 10l10-5 10 5-10 5z"></path><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
        counselling: '<svg class="vv-prompt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>'
      };
      var iconSvg = icons[iconKey] || icons.colleges;
      var arrowSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"></path></svg>';
      (queries || []).forEach(function(q) {
        var item = document.createElement("button");
        item.className = "vv-prompt-item";
        item.setAttribute("data-query", escapeHtml(q));
        item.innerHTML = iconSvg + '<span>' + escapeHtml(q) + '</span>' +
          '<div class="vv-prompt-arrow">' + arrowSvg + '</div>';
        item.addEventListener("click", function(e) {
          e.preventDefault();
          e.stopPropagation();
          opened = true;
          panel.classList.add("vv-open");
          if (bubble) bubble.setAttribute("aria-expanded", "true");
          sendMessage(q);
        });
        listEl.appendChild(item);
      });
    }

    sendBtn.addEventListener("click", function() { sendMessage(); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    input.addEventListener("input", resizeInput);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && opened) closeBtn.click();
    });

    document.addEventListener("click", function (e) {
      if (opened && !root.contains(e.target)) closeBtn.click();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
