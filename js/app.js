/**
 * 116 學年度大學申請入學 — 前端互動控制器
 * 依賴載入順序：sample-data.js → engine.js → wishlist.js → storage.js → app.js
 */
(function () {
  'use strict';

  var NS = window.GSAT116;
  var Engine = NS.Engine;
  var HistoryCompare = NS.HistoryCompare;
  var SpecialTracks = NS.SpecialTracks;
  var Exploration = NS.Exploration;
  var Wishlist = NS.Wishlist;
  var Storage = NS.Storage;
  var Encyclopedia = NS.Encyclopedia;

  var dataset = Storage.getInitialDataset();
  var state = Storage.loadState();
  var lastEval = null;
  var lastEvalSignature = '';
  var lastEvalDatasetRef = null;
  var evalByCode = {};
  var GUIDE_SEEN_KEY = 'gsat116_guide_seen_session_v1';
  var confirmCallback = null;
  var PAGE_SIZE = 50;
  var visibleLimit = PAGE_SIZE;
  var keywordTimer = null;
  var filterClickMode = 'cycle'; // 'cycle' | 'include' | 'exclude'
  var filterOptions = { publicPrivate: ['公立', '私立'], regions: [], studyGroups: [] };

  var QUICK_GROUPS = {
    stem: ['資訊', '工程', '數理化學', '地球環境'],
    business: ['財經', '管理'],
    med: ['醫藥衛生', '生命科學', '生物資源'],
    humanities: ['法政', '社會心理', '大眾傳播', '外語', '文史哲', '教育']
  };

  var PRESETS = {
    science: {
      scores: { '國': 13, '英': 14, '數A': 12, '數B': null, '社': null, '自': 13 },
      englishListening: 'A'
    },
    social: {
      scores: { '國': 14, '英': 13, '數A': 9, '數B': 13, '社': 14, '自': null },
      englishListening: 'B'
    }
  };
  var isDemoScoreActive = false;

  function matchesPreset(preset) {
    if (!preset) return false;
    var elMatch = (state.englishListening || '') === (preset.englishListening || '');
    if (!elMatch) return false;
    return Engine.SUBJECT_ORDER.every(function (subj) {
      var cur = state.scores[subj];
      var tar = preset.scores[subj];
      return (cur === undefined ? null : cur) === (tar === undefined ? null : tar);
    });
  }

  function renderDemoScorePill() {
    var pill = el('demoScorePill');
    if (pill) pill.hidden = !isDemoScoreActive;
  }

  function sanitizeProvenanceSources(sources) {
    if (!Array.isArray(sources)) return [];
    return sources
      .map(function (s) {
        return String(s || '')
          .replace(/（[^）]*\.input\.json）/gi, '')
          .replace(/\([^)]*\.input\.json\)/gi, '')
          .replace(/（[^）]*\.json）/gi, '')
          .replace(/\([^)]*\.json\)/gi, '')
          .trim();
      })
      .filter(Boolean);
  }

  function formatMarginText(margin) {
    if (margin === null || margin === undefined) return '—';
    return '距門檻 ' + (margin >= 0 ? '+' : '') + margin + ' 級';
  }

  var MARGIN_TOOLTIP = '正數代表高於去年門檻、負數代表低於門檻（已依跨年難度平移與採計科數標準化）';

  function formatConflictShortDate(dateStr) {
    var raw = String(dateStr || '').trim();
    if (!raw) return '';
    var m = raw.match(/(\d{1,2}\/\d{1,2})/);
    return m ? m[1] : raw.split(/[–~～-]/)[0].trim();
  }

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ---------- Toast 與確認彈窗（不使用 alert / confirm） ---------- */
  function showToast(message, type) {
    var box = el('toastContainer');
    var item = document.createElement('div');
    item.className = 'toast ' + (type || 'info');
    item.textContent = message;
    box.appendChild(item);
    setTimeout(function () {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.25s ease';
      setTimeout(function () { item.remove(); }, 260);
    }, 3200);
  }

  function openConfirm(title, message, onConfirm) {
    el('confirmModalTitle').textContent = title;
    el('confirmModalMessage').textContent = message;
    confirmCallback = onConfirm;
    el('confirmModalBackdrop').hidden = false;
    el('btnConfirmOk').focus();
  }

  function closeConfirm() {
    el('confirmModalBackdrop').hidden = true;
    confirmCallback = null;
  }

  function openModal(id) {
    el(id).hidden = false;
  }

  function closeModal(id) {
    el(id).hidden = true;
  }

  /* ---------- 資料來源狀態 ---------- */
  function renderDataSourceHeader() {
    var meta = (dataset && dataset.meta) || {};
    var settings = (dataset && dataset.settings) || {};
    var src = meta.source || 'sample';
    var deptCount = (dataset.departments || []).length;
    var modeTitle = src === 'google_sheets'
      ? 'Google Sheets 已連線'
      : (src === 'official_bundle' ? '內建 116 官方公開資料包' : '內建範本資料');
    var label = src === 'google_sheets'
      ? '已同步 Google Sheets（' + deptCount + ' 校系｜版本：' + (meta.data_version || '-') + '）'
      : (src === 'official_bundle'
        ? '內建 116 官方資料包（' + deptCount + ' 校系｜含 115 真實篩選與大考中心統計）'
        : '目前使用：內建範本資料（' + deptCount + ' 校系，v ' + (meta.data_version || '-') + '）');
    el('dataSourceLabel').textContent = label;

    var provEl = el('provisionalBanner');
    if (provEl) {
      var isProv = String(settings.gsat_116_provisional || '').toLowerCase() === 'true';
      provEl.hidden = !isProv;
      if (isProv) {
        provEl.textContent = '註：116 學測尚未放榜，目前暫沿用 115 學年度大考中心正式五標與累計人數表作為試算基準；正式放榜更新後將啟用 116 跨年換算。';
      }
    }

    var warnCount = (meta.validation_warnings || []).length;
    var statusHtml =
      '<strong>' + escapeHtml(modeTitle) + '</strong><br>' +
      '校系筆數：' + deptCount + '｜五標：' + (dataset.benchmarks || []).length + '｜累計表：' + (dataset.percentiles || []).length + '｜歷年門檻：' + (dataset.history || []).length + '<br>' +
      '資料版本：' + escapeHtml(meta.data_version || '未指定');
    if (meta.note) {
      statusHtml += '<br><span style="color:#526071">' + escapeHtml(meta.note) + '</span>';
    }
    if (warnCount > 0) {
      statusHtml += '<br><span style="color:#b45309">格式檢核提醒：' + warnCount + ' 項（建議於 Sheets 選單執行「檢核資料格式」）</span>';
    }
    el('dataModalStatus').innerHTML = statusHtml;
  }

  /* ---------- 多選保留／扣除標籤初始化與渲染 ---------- */
  function getDimArrays(dim) {
    var f = state.filters;
    if (dim === 'publicPrivate') return { inc: f.publicPrivateInclude, exc: f.publicPrivateExclude };
    if (dim === 'regions') return { inc: f.regionsInclude, exc: f.regionsExclude };
    return { inc: f.studyGroupsInclude, exc: f.studyGroupsExclude };
  }

  function formatDimTitle(base, dim) {
    var pair = getDimArrays(dim);
    var parts = [];
    if (pair.inc.length > 0) parts.push('保留 ' + pair.inc.length);
    if (pair.exc.length > 0) parts.push('扣除 ' + pair.exc.length);
    return parts.length > 0 ? base + '（' + parts.join('、') + '）' : base;
  }

  function populateFilterOptions() {
    var groups = {};
    var regions = {};
    (dataset.departments || []).forEach(function (d) {
      String(d.study_group || '').split(/[,，、]/).forEach(function (g) {
        var t = g.trim();
        if (t) groups[t] = true;
      });
      if (d.region) regions[d.region] = true;
    });

    var groupOrder = [
      '資訊', '工程', '數理化學', '醫藥衛生', '生命科學', '生物資源', '地球環境',
      '建築設計', '藝術', '社會心理', '大眾傳播', '外語', '文史哲', '教育',
      '法政', '管理', '財經', '遊憩運動', '其他'
    ];
    var regionOrder = ['北北基', '桃竹苗', '中彰投', '雲嘉南', '高屏', '宜花東離島'];

    filterOptions.publicPrivate = ['公立', '私立'];
    filterOptions.studyGroups = Object.keys(groups).sort(function (a, b) {
      var ia = groupOrder.indexOf(a);
      var ib = groupOrder.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    filterOptions.regions = Object.keys(regions).sort(function (a, b) {
      var ia = regionOrder.indexOf(a);
      var ib = regionOrder.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    renderAllFilterChips();
  }

  function renderChipContainer(containerId, dim, values) {
    var box = el(containerId);
    if (!box) return;
    var pair = getDimArrays(dim);
    box.innerHTML = values.map(function (val) {
      var isInc = pair.inc.indexOf(val) !== -1;
      var isExc = pair.exc.indexOf(val) !== -1;
      var cls = 'filter-chip' + (isInc ? ' is-include' : (isExc ? ' is-exclude' : ''));
      var prefix = isInc ? '✓ ' : (isExc ? '✕ ' : '');
      var aria = isInc ? '保留中' : (isExc ? '已扣除' : '未篩選');
      return (
        '<button type="button" class="' + cls + '" data-chip-dim="' + dim + '" data-chip-val="' + escapeHtml(val) + '" aria-pressed="' + (isInc || isExc ? 'true' : 'false') + '" title="' + escapeHtml(val) + '（' + aria + '）">' +
          prefix + escapeHtml(val) +
        '</button>'
      );
    }).join('');

    box.querySelectorAll('.filter-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        toggleChipValue(btn.getAttribute('data-chip-dim'), btn.getAttribute('data-chip-val'));
      });
    });
  }

  function renderAllFilterChips() {
    renderChipContainer('desktopPublicChips', 'publicPrivate', filterOptions.publicPrivate);
    renderChipContainer('mobilePublicChips', 'publicPrivate', filterOptions.publicPrivate);
    renderChipContainer('desktopRegionChips', 'regions', filterOptions.regions);
    renderChipContainer('mobileRegionChips', 'regions', filterOptions.regions);
    renderChipContainer('desktopGroupChips', 'studyGroups', filterOptions.studyGroups);
    renderChipContainer('mobileGroupChips', 'studyGroups', filterOptions.studyGroups);

    el('desktopPublicTitle').textContent = formatDimTitle('公私立', 'publicPrivate');
    el('mobilePublicTitle').textContent = formatDimTitle('公私立', 'publicPrivate');
    el('desktopRegionTitle').textContent = formatDimTitle('地區', 'regions');
    el('mobileRegionTitle').textContent = formatDimTitle('地區', 'regions');
    el('desktopGroupTitle').textContent = formatDimTitle('目標學群（可多選保留／扣除）', 'studyGroups');
    el('mobileGroupTitle').textContent = formatDimTitle('目標學群', 'studyGroups');

    renderActiveFiltersBar();
  }

  function renderActiveFiltersBar() {
    var f = state.filters;
    var pills = [];
    function pushDim(dim, labelPrefix) {
      var pair = getDimArrays(dim);
      pair.inc.forEach(function (v) {
        pills.push({ kind: 'inc', dim: dim, val: v, text: '✓ ' + labelPrefix + v });
      });
      pair.exc.forEach(function (v) {
        pills.push({ kind: 'exc', dim: dim, val: v, text: '✕ ' + labelPrefix + v });
      });
    }
    pushDim('studyGroups', '');
    pushDim('publicPrivate', '');
    pushDim('regions', '');
    if (f.keyword.trim()) {
      pills.push({ kind: 'kw', dim: 'keyword', val: '', text: '含：' + f.keyword.trim() });
    }
    if (f.excludeKeyword.trim()) {
      pills.push({ kind: 'ekw', dim: 'excludeKeyword', val: '', text: '✕ 排除：' + f.excludeKeyword.trim() });
    }
    if (f.onlyChanged) {
      pills.push({ kind: 'inc', dim: 'onlyChanged', val: '', text: '僅看制度異動' });
    }
    if (f.changeDirection) {
      var dirLabelMap = {
        favorable: '異動方向：利多變寬',
        strict: '異動方向：風險變嚴',
        mixed: '異動方向：利弊互見',
        neutral: '異動方向：微調／其他',
        structural: '異動方向：改科目／無歷年'
      };
      pills.push({
        kind: f.changeDirection === 'strict' ? 'exc' : (f.changeDirection === 'neutral' ? 'kw' : 'inc'),
        dim: 'changeDirection',
        val: f.changeDirection,
        text: dirLabelMap[f.changeDirection] || f.changeDirection
      });
    }
    if (f.onlyNoExam) {
      pills.push({ kind: 'inc', dim: 'onlyNoExam', val: '', text: '僅看免到場／自由參加' });
    }
    if (f.specialTrackMode && f.specialTrackMode !== 'all') {
      pills.push({
        kind: f.specialTrackMode === 'hide_restricted' ? 'exc' : 'inc',
        dim: 'specialTrackMode',
        val: f.specialTrackMode,
        text: f.specialTrackMode === 'hide_restricted' ? '隱藏扶弱／特定身分組' : '僅看扶弱／特定身分組'
      });
    }

    var mCountEl = el('mobileFilterCount');
    if (mCountEl) {
      mCountEl.textContent = pills.length > 0 ? ' (' + pills.length + ')' : '';
    }

    var dMetaEl = el('desktopFilterMeta');
    if (dMetaEl) {
      dMetaEl.textContent = pills.length > 0 ? ('已套用 ' + pills.length + ' 項') : '全部顯示';
      dMetaEl.classList.toggle('has-filters', pills.length > 0);
    }

    var bar = el('activeFiltersBar');
    if (!bar) return;

    // 同步整合暖琥珀色探索標記膠囊（無外框單行合併顯示）
    var explorePill = null;
    if (Exploration && Exploration.hasActiveExploration(state.exploration)) {
      var ex = Exploration.normalizeExploration(state.exploration);
      var rec = Exploration.getRecommendedGroups(ex);
      var expLabel = '';
      if (ex.explorationGroups.length > 0) {
        expLabel = ex.explorationGroups.length <= 3
          ? ex.explorationGroups.join('、')
          : ex.explorationGroups.slice(0, 2).join('、') + ' 等 ' + ex.explorationGroups.length + ' 學群';
      } else if (rec.primaryGroups.length > 0) {
        expLabel = rec.primaryGroups.length <= 3
          ? rec.primaryGroups.join('、')
          : rec.primaryGroups.slice(0, 2).join('、') + ' 等 ' + rec.primaryGroups.length + ' 學群';
      } else if (ex.flatProfile) {
        expLabel = '廣泛探索（平坦型）';
      } else if (ex.aptitudes.length > 0) {
        expLabel = '多元性向（' + ex.aptitudes.length + ' 項）';
      }
      if (expLabel) {
        explorePill = {
          text: '✦ 探索標記：' + expLabel,
          title: '未符合者仍正常顯示，以免錯失跨領域機會（點擊 × 可清除探索設定）'
        };
      }
    }

    if (pills.length === 0 && !explorePill) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }

    bar.hidden = false;
    var htmlParts = [];
    if (pills.length > 0) {
      htmlParts.push('<span class="active-filters-label">目前套用：</span>');
      htmlParts.push(pills.map(function (p) {
        var cls = 'active-pill ' + (p.kind === 'exc' || p.kind === 'ekw' ? 'exc' : 'inc');
        return '<button type="button" class="' + cls + '" data-rm-dim="' + p.dim + '" data-rm-val="' + escapeHtml(p.val) + '" title="點擊移除此條件">' +
          escapeHtml(p.text) + ' ×</button>';
      }).join(''));
    }
    if (explorePill) {
      htmlParts.push(
        '<button type="button" class="active-pill explore" data-rm-explore="1" title="' + escapeHtml(explorePill.title) + '">' +
          escapeHtml(explorePill.text) + ' ×</button>'
      );
    }
    htmlParts.push('<button type="button" class="link-reset-btn active-filters-clear" id="btnBarClearFilters">全部清除</button>');
    bar.innerHTML = htmlParts.join('');

    bar.querySelectorAll('[data-rm-dim]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        removeSingleFilter(btn.getAttribute('data-rm-dim'), btn.getAttribute('data-rm-val'));
      });
    });
    var rmExpBtn = bar.querySelector('[data-rm-explore]');
    if (rmExpBtn) {
      rmExpBtn.addEventListener('click', function () {
        if (!Exploration) return;
        state.exploration = Exploration.getDefaultExploration();
        Storage.saveState(state);
        renderExplorationPanel();
        recalculateAndRender();
        showToast('已清除探索設定', 'info');
      });
    }
    var clearBtn = el('btnBarClearFilters');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (Exploration && Exploration.hasActiveExploration(state.exploration)) {
          state.exploration = Exploration.getDefaultExploration();
          renderExplorationPanel();
        }
        clearAllFilters();
      });
    }
  }

  function removeSingleFilter(dim, val) {
    var f = state.filters;
    if (dim === 'keyword') f.keyword = '';
    else if (dim === 'excludeKeyword') f.excludeKeyword = '';
    else if (dim === 'onlyChanged') f.onlyChanged = false;
    else if (dim === 'changeDirection') f.changeDirection = '';
    else if (dim === 'onlyNoExam') f.onlyNoExam = false;
    else if (dim === 'specialTrackMode') f.specialTrackMode = 'all';
    else {
      var pair = getDimArrays(dim);
      pair.inc = pair.inc.filter(function (v) { return v !== val; });
      pair.exc = pair.exc.filter(function (v) { return v !== val; });
      assignDimArrays(dim, pair);
    }
    syncFilterControlsFromState();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function assignDimArrays(dim, pair) {
    var f = state.filters;
    if (dim === 'publicPrivate') {
      f.publicPrivateInclude = pair.inc;
      f.publicPrivateExclude = pair.exc;
    } else if (dim === 'regions') {
      f.regionsInclude = pair.inc;
      f.regionsExclude = pair.exc;
    } else {
      f.studyGroupsInclude = pair.inc;
      f.studyGroupsExclude = pair.exc;
    }
  }

  function toggleChipValue(dim, val) {
    var pair = getDimArrays(dim);
    var inc = pair.inc.slice();
    var exc = pair.exc.slice();
    var inInc = inc.indexOf(val) !== -1;
    var inExc = exc.indexOf(val) !== -1;

    if (filterClickMode === 'include') {
      if (inInc) inc = inc.filter(function (v) { return v !== val; });
      else {
        exc = exc.filter(function (v) { return v !== val; });
        inc.push(val);
      }
    } else if (filterClickMode === 'exclude') {
      if (inExc) exc = exc.filter(function (v) { return v !== val; });
      else {
        inc = inc.filter(function (v) { return v !== val; });
        exc.push(val);
      }
    } else {
      // 三態循環：未選 → 保留 → 扣除 → 未選
      if (!inInc && !inExc) {
        inc.push(val);
      } else if (inInc) {
        inc = inc.filter(function (v) { return v !== val; });
        exc.push(val);
      } else {
        exc = exc.filter(function (v) { return v !== val; });
      }
    }

    assignDimArrays(dim, { inc: inc, exc: exc });
    renderAllFilterChips();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function applyQuickGroup(presetKey) {
    var targetGroups = (QUICK_GROUPS[presetKey] || []).filter(function (g) {
      return filterOptions.studyGroups.indexOf(g) !== -1;
    });
    if (targetGroups.length === 0) return;

    var pair = getDimArrays('studyGroups');
    var inc = pair.inc.slice();
    var exc = pair.exc.slice();

    if (filterClickMode === 'exclude') {
      targetGroups.forEach(function (g) {
        inc = inc.filter(function (v) { return v !== g; });
        if (exc.indexOf(g) === -1) exc.push(g);
      });
      showToast('已批次扣除「' + targetGroups.join('、') + '」', 'info');
    } else {
      targetGroups.forEach(function (g) {
        exc = exc.filter(function (v) { return v !== g; });
        if (inc.indexOf(g) === -1) inc.push(g);
      });
      showToast('已批次保留「' + targetGroups.join('、') + '」', 'success');
    }

    assignDimArrays('studyGroups', { inc: inc, exc: exc });
    renderAllFilterChips();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function resetDimension(dim) {
    assignDimArrays(dim, { inc: [], exc: [] });
    renderAllFilterChips();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function clearAllFilters() {
    state.filters = Storage.getDefaultFilters();
    syncFilterControlsFromState();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
    showToast('已清除全部篩選條件', 'info');
  }

  function syncFilterControlsFromState() {
    var f = state.filters;
    el('filterKeyword').value = f.keyword;
    el('mFilterKeyword').value = f.keyword;
    el('filterExcludeKeyword').value = f.excludeKeyword;
    el('mFilterExcludeKeyword').value = f.excludeKeyword;
    el('filterOnlyChanged').checked = !!f.onlyChanged;
    el('mFilterOnlyChanged').checked = !!f.onlyChanged;
    el('filterOnlyNoExam').checked = !!f.onlyNoExam;
    el('mFilterOnlyNoExam').checked = !!f.onlyNoExam;
    el('filterShowHidden').checked = !!f.showHidden;
    el('mFilterShowHidden').checked = !!f.showHidden;
    var stSel = el('filterSpecialTrackMode');
    var mStSel = el('mFilterSpecialTrackMode');
    var stMode = f.specialTrackMode || 'all';
    if (stSel) stSel.value = stMode;
    if (mStSel) mStSel.value = stMode;
    renderAllFilterChips();
  }

  /* ---------- 學測成績輸入區 ---------- */
  function getStandardTag(subject, score) {
    if (score === null || score === undefined || !lastEval) return '';
    var st = lastEval.standardsTarget[subject];
    if (!st) return '';
    if (score >= st.top) return '頂標';
    if (score >= st.front) return '前標';
    if (score >= st.avg) return '均標';
    if (score >= st.back) return '後標';
    if (score >= st.bottom) return '底標';
    return '未達底';
  }

  function renderScoreInputs() {
    var container = el('scoreInputsContainer');
    var scoreOpts = '<option value="">未考</option>';
    for (var s = 15; s >= 0; s--) {
      scoreOpts += '<option value="' + s + '">' + s + ' 級分</option>';
    }

    var html = Engine.SUBJECT_ORDER.map(function (subj) {
      return (
        '<div class="score-cell">' +
          '<label for="score_' + escapeHtml(subj) + '">' +
            '<span>' + escapeHtml(subj) + '</span>' +
            '<span class="score-std-tag" id="stdTag_' + escapeHtml(subj) + '"></span>' +
          '</label>' +
          '<select class="score-select" id="score_' + escapeHtml(subj) + '" data-subject="' + escapeHtml(subj) + '">' +
            scoreOpts +
          '</select>' +
        '</div>'
      );
    }).join('');

    html +=
      '<div class="score-cell">' +
        '<label for="score_el"><span>英聽</span><span class="score-std-tag">等級</span></label>' +
        '<select class="score-select" id="score_el">' +
          '<option value="">未考</option>' +
          '<option value="A">A 級</option>' +
          '<option value="B">B 級</option>' +
          '<option value="C">C 級</option>' +
          '<option value="F">F 級</option>' +
        '</select>' +
      '</div>';

    container.innerHTML = html;

    // 填入目前 state 值並綁定事件
    Engine.SUBJECT_ORDER.forEach(function (subj) {
      var sel = el('score_' + subj);
      sel.value = (state.scores[subj] === null || state.scores[subj] === undefined) ? '' : String(state.scores[subj]);
      sel.addEventListener('change', function () {
        isDemoScoreActive = false;
        renderDemoScorePill();
        state.scores[subj] = sel.value === '' ? null : Number(sel.value);
        Storage.saveState(state);
        recalculateAndRender();
      });
    });

    var elSel = el('score_el');
    elSel.value = state.englishListening || '';
    elSel.addEventListener('change', function () {
      isDemoScoreActive = false;
      renderDemoScorePill();
      state.englishListening = elSel.value;
      Storage.saveState(state);
      recalculateAndRender();
    });
  }

  function syncScoreControlsFromState() {
    Engine.SUBJECT_ORDER.forEach(function (subj) {
      var sel = el('score_' + subj);
      if (sel) sel.value = (state.scores[subj] === null || state.scores[subj] === undefined) ? '' : String(state.scores[subj]);
    });
    var elSel = el('score_el');
    if (elSel) elSel.value = state.englishListening || '';
  }

  function renderPercentileSummary() {
    var parts = [];
    Engine.SUBJECT_ORDER.forEach(function (subj) {
      var val = state.scores[subj];
      var pct = lastEval.userPercentiles[subj];
      var tag = getStandardTag(subj, val);
      var tagEl = el('stdTag_' + subj);
      if (tagEl) tagEl.textContent = tag;
      if (val !== null && val !== undefined && pct !== null) {
        parts.push('<span><strong>' + escapeHtml(subj) + '</strong> ' + val + ' 級分（前 ' + pct + '%）</span>');
      }
    });
    var settings = (dataset && dataset.settings) || {};
    var isProv = String(settings.gsat_116_provisional || '').toLowerCase() === 'true';
    var pctTitle = lastEval.config.targetYear + ' 累計中位百分位' + (isProv ? '（暫用 115 基準）' : '') + '：';
    el('percentileSummary').innerHTML = parts.length > 0
      ? '<span><strong>' + escapeHtml(pctTitle) + '</strong></span>' + parts.join('')
      : '<span>請選擇至少一科已報考之學測級分開始試算。</span>';
  }

  /* ---------- 篩選與統計 ---------- */
  function matchesFilters(item) {
    if (!Engine.matchesFilters(item, state.filters)) return false;
    if (SpecialTracks && state.filters.specialTrackMode && state.filters.specialTrackMode !== 'all') {
      var d = item && item.dept ? item.dept : item;
      var entry = (Encyclopedia && d && d.dept_code) ? Encyclopedia.getIndexEntry(d.dept_code) : null;
      if (!SpecialTracks.matchesSpecialTrackFilter(d, state.filters.specialTrackMode, entry)) return false;
    }
    return true;
  }

  function renderSpecialTrackBadgeHtml(dept, entry) {
    if (!SpecialTracks || !dept) return '';
    var info = SpecialTracks.inspectSpecialTrack(dept, entry);
    if (!info) return '';
    return '<span class="special-track-pill cat-' + escapeHtml(info.category) + '" title="' + escapeHtml(info.trackName + '：' + info.summary) + '">' +
      escapeHtml(info.badgeLabel) + '</span>';
  }

  function renderSpecialTrackCardHtml(dept, entry, cacUrl) {
    if (!SpecialTracks || !dept) return '';
    var info = SpecialTracks.inspectSpecialTrack(dept, entry);
    if (!info) return '';
    var extraLine = (info.extraTracks && info.extraTracks.length > 0)
      ? '<p><strong>併屬組別：</strong>' + escapeHtml(info.extraTracks.map(function (t) { return t.trackName; }).join('、')) + '</p>'
      : '';
    var urlLine = cacUrl
      ? ' <a href="' + escapeHtml(cacUrl) + '" target="_blank" rel="noopener noreferrer">查閱 116 官方分則 ↗</a>'
      : '';
    return (
      '<div class="special-track-card cat-' + escapeHtml(info.category) + '">' +
        '<div class="special-track-card-head">' +
          '<span class="special-track-pill cat-' + escapeHtml(info.category) + '">' + escapeHtml(info.badgeLabel) + '</span>' +
          '<strong>特殊招生組別資格說明｜' + escapeHtml(info.trackName) + '</strong>' +
        '</div>' +
        '<p>' + escapeHtml(info.summary) + '</p>' +
        extraLine +
        '<p><strong>常見資格門檻：</strong>' + escapeHtml(info.eligibility) + '</p>' +
        '<p><strong>風險與提醒：</strong>' + escapeHtml(info.riskNote) + '</p>' +
        '<p class="special-track-verify">' + escapeHtml(info.verifyHint) + urlLine + '</p>' +
      '</div>'
    );
  }

  function renderSpecialTrackWishlistNoteHtml(items) {
    if (!SpecialTracks || !Array.isArray(items) || items.length === 0) return '';
    var cnt = SpecialTracks.countRestrictedInList(items, Encyclopedia ? Encyclopedia.getIndex() : null);
    if (cnt <= 0) return '';
    return '<div class="health-special-warn"><strong>⚠ 特殊身分／扶弱提醒：</strong>已選入特殊身分／扶弱專組（' + cnt + ' 個），請務必確認符合簡章資格證明，避免審查不符浪費志願。</div>';
  }

  function renderStats(filteredAll) {
    var c = { total: filteredAll.length, dream: 0, stable: 0, safe: 0, changedAny: 0, changed: 0, high_risk: 0, unqualified: 0 };
    filteredAll.forEach(function (r) {
      c[r.tier] = (c[r.tier] || 0) + 1;
      if (r.changeInfo.isChanged) c.changedAny += 1;
    });

    el('statsSummaryGrid').innerHTML = [
      { tab: 'all', cls: '', label: '符合篩選校系', value: c.total },
      { tab: 'dream', cls: 'stat-dream', label: '🟠 夢幻衝刺', value: c.dream },
      { tab: 'stable', cls: 'stat-stable', label: '🔵 穩健落點', value: c.stable },
      { tab: 'safe', cls: 'stat-safe', label: '🟢 安全保底', value: c.safe },
      { tab: 'changed', cls: 'stat-changed', label: '⚠️ 含制度異動', value: c.changedAny }
    ].map(function (s) {
      return (
        '<button type="button" class="stat-card ' + s.cls + '" data-jump-tab="' + s.tab + '">' +
          '<div class="stat-label">' + s.label + '</div>' +
          '<div class="stat-value">' + s.value + '</div>' +
        '</button>'
      );
    }).join('');

    el('statsSummaryGrid').querySelectorAll('[data-jump-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeTab = btn.getAttribute('data-jump-tab');
        Storage.saveState(state);
        updateTabsAndResults(filteredAll);
      });
    });

    el('tabCountAll').textContent = String(state.filters.showHidden ? c.total : (c.dream + c.stable + c.safe + c.changed));
    el('tabCountDream').textContent = String(c.dream);
    el('tabCountStable').textContent = String(c.stable);
    el('tabCountSafe').textContent = String(c.safe);
    el('tabCountChanged').textContent = String(c.changedAny);
    el('tabCountOther').textContent = String(c.high_risk + c.unqualified);
  }

  /* ---------- 校系結果卡片渲染 ---------- */
  function formatThresholdSummary(item) {
    if (item && item.thresholdSummary) return item.thresholdSummary;
    if (item && item.thresholdYear && item.thresholdChain) {
      return item.thresholdYear + ' 篩選：' + item.thresholdChain;
    }
    return '無歷年門檻';
  }

  function formatQuotaText(dept, quotaDiffPct) {
    var q116 = dept.quota_116;
    var q115 = dept.quota_115;
    if (q116 === null || q116 === undefined || q116 === '') return '名額未詳';
    if (!q115) return '名額 ' + q116 + ' 人（新設）';
    if (quotaDiffPct === null || quotaDiffPct === 0) return '名額 ' + q116 + ' 人';
    return '名額 ' + q116 + ' 人（115：' + q115 + '，' + (quotaDiffPct > 0 ? '+' : '') + quotaDiffPct + '%）';
  }

  function formatExamDate(dept) {
    if (Engine.isNoOnSiteExam(dept)) {
      return dept.exam_date_note ? dept.exam_date_note : '免到場／自由參加';
    }
    if (!dept.exam_date_start || !String(dept.exam_date_start).trim()) {
      return '日期未公告';
    }
    if (dept.exam_date_start === dept.exam_date_end || !dept.exam_date_end) {
      return dept.exam_date_start;
    }
    return dept.exam_date_start + ' ～ ' + dept.exam_date_end;
  }

  /* ---------- 共用雙層圖像化卡片：學測檢定標準 × 篩選倍率 ---------- */
  var FULL_SUBJ_NAMES = {
    '國': '國文',
    '英': '英文',
    '數A': '數學A',
    '數B': '數學B',
    '社': '社會',
    '自': '自然',
    '英聽': '英聽',
    '數A/數B(擇一)': '數A／數B 擇一'
  };

  function formatCriteriaSubjName(subj) {
    var s = String(subj || '').trim();
    if (FULL_SUBJ_NAMES[s]) return FULL_SUBJ_NAMES[s];
    return s;
  }

  function hasUserEnteredScoreForCheck(ck) {
    if (!ck) return false;
    if (ck.subject === '英聽') {
      return !!(state.englishListening && String(state.englishListening).trim());
    }
    if (ck.subject === '數A/數B(擇一)') {
      return (state.scores['數A'] !== null && state.scores['數A'] !== undefined) ||
        (state.scores['數B'] !== null && state.scores['數B'] !== undefined);
    }
    return ck.userScore !== null && ck.userScore !== undefined && ck.userScore !== '';
  }

  function renderCriteriaVisualPanel(dept, evalResult, opts) {
    if (!dept) return '';
    var compact = !!(opts && opts.compact);

    // 1. 學測成績檢定標準
    var checks = [];
    if (evalResult && evalResult.reqResult && Array.isArray(evalResult.reqResult.checks)) {
      checks = evalResult.reqResult.checks;
    } else {
      // 無評估結果時（例如單獨傳入主表物件）直接由 dept 欄位解析
      var reqMa = String(dept.req_ma || '').trim();
      var reqMb = String(dept.req_mb || '').trim();
      var either = !!(reqMa && reqMb);
      [
        ['req_ch', '國'], ['req_en', '英'], ['req_ma', '數A'],
        ['req_mb', '數B'], ['req_so', '社'], ['req_sc', '自']
      ].forEach(function (pair) {
        if (either && (pair[1] === '數A' || pair[1] === '數B')) return;
        var val = String(dept[pair[0]] || '').trim();
        if (val) checks.push({ subject: pair[1], reqLabel: val + '標', requiredScore: null, userScore: null, passed: null });
      });
      if (either) {
        checks.push({
          subject: '數A/數B(擇一)',
          reqLabel: reqMa === reqMb ? (reqMa + '標') : (reqMa + '／' + reqMb + '標'),
          requiredScore: '',
          userScore: null,
          passed: null
        });
      }
      var reqEl = String(dept.req_el || '').trim().toUpperCase();
      if (reqEl) checks.push({ subject: '英聽', reqLabel: reqEl + '級', requiredScore: '', userScore: null, passed: null });
    }

    var hasAnyUserScore = Engine.SUBJECT_ORDER.some(function (s) {
      return state.scores[s] !== null && state.scores[s] !== undefined;
    }) || !!(state.englishListening && String(state.englishListening).trim());

    var reqGridHtml = '';
    if (checks.length === 0) {
      reqGridHtml = '<div class="criteria-empty">本系無設學測檢定門檻</div>';
    } else {
      reqGridHtml = '<div class="criteria-grid criteria-grid-req">' + checks.map(function (ck) {
        var displayVal = ck.reqLabel || '—';
        if (ck.subject === '數A/數B(擇一)') {
          var rA = String(dept.req_ma || '').trim();
          var rB = String(dept.req_mb || '').trim();
          if (rA && rB) {
            displayVal = rA === rB ? (rA + '標') : (rA + '／' + rB + '標');
          }
        } else if (ck.subject === '英聽') {
          displayVal = String(ck.reqLabel || '').replace(/\s+/g, '');
        }

        var statusHtml = '';
        var cellMod = '';
        if (ck.passed !== null && ck.passed !== undefined) {
          if (hasUserEnteredScoreForCheck(ck)) {
            if (ck.passed) {
              cellMod = ' is-pass';
              statusHtml = '<span class="criteria-status is-pass">✓ 達標</span>';
            } else {
              cellMod = ' is-fail';
              statusHtml = '<span class="criteria-status is-fail">✕ 未達</span>';
            }
          } else if (hasAnyUserScore) {
            cellMod = ' is-fail';
            statusHtml = '<span class="criteria-status is-fail" title="尚未輸入該科成績">✕ 未考</span>';
          }
        }

        var scoreSub = (ck.subject !== '英聽' && ck.subject !== '數A/數B(擇一)' && ck.requiredScore !== null && ck.requiredScore !== undefined && ck.requiredScore !== '')
          ? '<span class="criteria-sub-note">' + escapeHtml(ck.requiredScore) + ' 級分</span>'
          : '';

        return (
          '<div class="criteria-cell criteria-cell-req' + cellMod + '">' +
            '<div class="criteria-value">' + escapeHtml(displayVal) + '</div>' +
            '<div class="criteria-subj">' + escapeHtml(formatCriteriaSubjName(ck.subject)) + '</div>' +
            (scoreSub || statusHtml ? '<div class="criteria-meta-row">' + scoreSub + statusHtml + '</div>' : '') +
          '</div>'
        );
      }).join('') + '</div>';
    }

    // 2. 學測篩選倍率（同倍率科目自動合併為單張磁磚，嚴格由大到小排列，最小倍率標記為「最終決戰關」）
    var rawStages = [];
    if (evalResult && Array.isArray(evalResult.stages116) && evalResult.stages116.length > 0) {
      rawStages = evalResult.stages116.slice();
    } else {
      for (var i = 1; i <= 5; i++) {
        var sExpr = Engine.normalizeExpr(dept['m' + i + '_subj']);
        var rRaw = dept['m' + i + '_ratio'];
        var rNum = (rRaw !== '' && rRaw !== null && rRaw !== undefined) ? Number(rRaw) : NaN;
        if (sExpr && isFinite(rNum) && rNum > 0) {
          rawStages.push({ rawOrder: i, subj_expr: sExpr, ratio: rNum });
        }
      }
    }
    var stages = Engine.mergeSameRatioStages(rawStages);

    var multGridHtml = '';
    if (stages.length === 0) {
      multGridHtml = '<div class="criteria-empty">本系未公布學測篩選倍率</div>';
    } else {
      var minRatio = stages.reduce(function (m, st) { return st.ratio < m ? st.ratio : m; }, stages[0].ratio);
      var stageRank = 0;
      var prevRatio = null;

      multGridHtml = '<div class="criteria-grid criteria-grid-mult">' + stages.map(function (st) {
        if (prevRatio === null || st.ratio < prevRatio) {
          stageRank += 1;
        }
        prevRatio = st.ratio;
        var isFinal = st.ratio === minRatio;
        var stageLabel = isFinal ? '最終決戰關' : ('第 ' + stageRank + ' 關');
        var ratioStr = Number.isInteger(st.ratio) ? String(st.ratio) : String(st.ratio);
        var isCombo = String(st.subj_expr || '').indexOf('+') !== -1;
        var subjDisplay = isCombo
          ? String(st.subj_expr).replace(/\+/g, ' + ')
          : formatCriteriaSubjName(st.subj_expr);

        return (
          '<div class="criteria-cell criteria-cell-mult' + (isFinal ? ' is-final' : '') + '">' +
            '<span class="criteria-stage-tag' + (isFinal ? ' is-final' : '') + '">' + stageLabel + '</span>' +
            '<div class="criteria-value">' + escapeHtml(ratioStr) + '</div>' +
            '<div class="criteria-subj' + (isCombo ? ' is-combo' : '') + '">' + escapeHtml(subjDisplay) + '</div>' +
          '</div>'
        );
      }).join('') + '</div>' +
      '<p class="criteria-hint">倍率大先篩，倍率越小代表最後越關鍵（同倍率科目已合併顯示）</p>';
    }

    return (
      '<section class="criteria-panel' + (compact ? ' is-compact' : '') + '" aria-label="學測成績檢定標準與篩選倍率">' +
        '<div class="criteria-band criteria-band-req">' +
          '<div class="criteria-banner criteria-banner-req">' +
            '<span class="criteria-banner-title">學測成績檢定標準</span>' +
            '<span class="criteria-banner-count">' + (checks.length > 0 ? ('共 ' + checks.length + ' 項') : '無門檻') + '</span>' +
          '</div>' +
          '<div class="criteria-body">' + reqGridHtml + '</div>' +
        '</div>' +
        '<div class="criteria-band criteria-band-mult">' +
          '<div class="criteria-banner criteria-banner-mult">' +
            '<span class="criteria-banner-title">學測篩選倍率</span>' +
            '<span class="criteria-banner-count">' + (stages.length > 0 ? ('共 ' + stages.length + ' 關 · 大→小') : '未詳') + '</span>' +
          '</div>' +
          '<div class="criteria-body">' + multGridHtml + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderThreeYearHistoryHtml(item, opts) {
    if (!HistoryCompare || !item || !item.dept) return '';
    var extra = window.GSAT_HISTORY_EXTRA || null;
    var comp = HistoryCompare.buildThreeYearComparison(
      item.dept,
      item.yearDetails,
      dataset ? dataset.benchmarks : [],
      extra
    );
    var inDrawer = !!(opts && opts.inDrawer);

    var rowsHtml = comp.rows.map(function (r) {
      var stagesHtml = '';
      if (!r.hasRecord) {
        stagesHtml = '<span class="hy-empty">無對應紀錄（新設、改組或更名）</span>';
      } else {
        var chips = r.stages.map(function (st) {
          var ratioTxt = (st.ratio !== null && st.ratio !== undefined && st.ratio !== '') ? ('(' + st.ratio + ')') : '';
          return '<span class="hy-stage-chip">' +
            '<span class="hy-subj">' + escapeHtml(st.subj_expr) + '</span>' +
            (ratioTxt ? '<span class="hy-ratio">' + escapeHtml(ratioTxt) + '</span>' : '') +
            '<span class="hy-eq">=</span>' +
            '<strong class="hy-score">' + escapeHtml(String(st.cutoff_score)) + '</strong>' +
          '</span>';
        });
        stagesHtml = '<div class="hy-stages-flow">' +
          chips.join('<span class="hy-arrow" aria-hidden="true">→</span>') +
          (r.tie ? '<span class="hy-tie-badge" title="該年度最後一關啟動同級分超額篩選">超篩 *</span>' : '') +
          (r.note ? '<span class="hy-note-inline">' + escapeHtml(r.note) + '</span>' : '') +
        '</div>';
      }

      var flags = [];
      if (r.diffFrom116) {
        flags.push('<span class="hy-flag is-diff">⚠ 採計與 116 不同</span>');
      }
      if (r.oldCode) {
        flags.push('<span class="hy-flag is-code">原代碼 ' + escapeHtml(r.oldCode) + '</span>');
      }
      var flagsHtml = flags.length ? ('<div class="hy-flags">' + flags.join('') + '</div>') : '';

      return (
        '<tr class="' + (r.isBaseline ? 'is-baseline' : '') + (r.hasRecord ? '' : ' is-missing') + '">' +
          '<th scope="row" class="hy-col-year">' +
            '<span class="hy-yr-num">' + r.year + '</span>' +
            '<span class="hy-yr-role">' + escapeHtml(r.roleLabel) + '</span>' +
          '</th>' +
          '<td class="hy-col-data">' + stagesHtml + flagsHtml + '</td>' +
        '</tr>'
      );
    }).join('');

    var benchItemsHtml = comp.benchmarksBar.map(function (b) {
      var segs = [115, 114, 113].map(function (yr) {
        var s = b.byYear[yr];
        var txt = s ? (s.top + '/' + s.front + '/' + s.avg) : '—';
        return '<span class="hy-bm-seg' + (yr === 115 ? ' is-base' : '') + '">' + yr + '(' + txt + ')</span>';
      }).join('<span class="hy-bm-sep">｜</span>');
      var vals = [115, 114, 113].map(function (yr) { return b.byYear[yr] ? b.byYear[yr].avg : null; }).filter(function (v) { return v !== null; });
      var varied = vals.length >= 2 && (Math.max.apply(null, vals) - Math.min.apply(null, vals) >= 2);
      return (
        '<div class="hy-bm-item' + (varied ? ' is-varied' : '') + '">' +
          '<span class="hy-bm-subj">' + escapeHtml(b.subject) + ' 頂/前/均：</span>' +
          '<span class="hy-bm-vals">' + segs + '</span>' +
        '</div>'
      );
    }).join('');

    var benchBlockHtml = comp.benchmarksBar.length > 0
      ? (
        '<div class="hy-bm-bar" aria-label="該系採計科目三年五標參考">' +
          '<div class="hy-bm-head">當年五標參考（判斷試題難易度，非直接扣分）</div>' +
          '<div class="hy-bm-list">' + benchItemsHtml + '</div>' +
        '</div>'
      )
      : '';

    var wrapCls = 'hy-compare-card' + (inDrawer ? ' is-drawer' : '');
    return (
      '<section class="' + wrapCls + '" aria-label="近三年官方篩選標準對照">' +
        '<div class="hy-compare-head">' +
          '<span class="hy-compare-title">近三年官方篩選標準對照（115／114／113）</span>' +
          '<span class="hy-compare-sub">純參照顯示・落點仍以 115 計算</span>' +
        '</div>' +
        '<div class="hy-table-wrap">' +
          '<table class="hy-table">' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        benchBlockHtml +
        '<p class="hy-footnote">註：資料來源為大學甄選入學委員會（CAC）與大考中心（CEEC）官方公告；標示「*」表示該年度啟動同級分超額篩選。</p>' +
      '</section>'
    );
  }

  function renderPrintHistoryRefHtml(item) {
    if (!HistoryCompare || !item || !item.dept) return '';
    var extra = window.GSAT_HISTORY_EXTRA || null;
    var comp = HistoryCompare.buildThreeYearComparison(
      item.dept,
      item.yearDetails,
      dataset ? dataset.benchmarks : [],
      extra
    );
    var extraRows = comp.rows.filter(function (r) { return !r.isBaseline; });
    var lines = extraRows.map(function (r) {
      if (!r.hasRecord) return '';
      var tags = [];
      if (r.diffFrom116) tags.push('⚠採計與116不同');
      if (r.oldCode) tags.push('原碼' + r.oldCode);
      var tagTxt = tags.length ? (' [' + tags.join('・') + ']') : '';
      return '<div class="print-hy-line"><strong>' + r.year + ' 篩選：</strong>' +
        escapeHtml(r.compactText) + escapeHtml(tagTxt) + '</div>';
    }).filter(Boolean);
    if (!lines.length) return '';
    return '<div class="print-hy-ref" aria-label="近兩年篩選參考">' + lines.join('') + '</div>';
  }

  function buildDetailsHtml(item) {
    var histTables = item.yearDetails.map(function (yd) {
      var rows = yd.stages.map(function (st) {
        var tr = st.translation;
        var methodLabel = '';
        if (tr.valid) {
          methodLabel = tr.method === 'combo_table'
            ? '官方組合表'
            : (tr.method === 'single_table' ? '單科換算' : '單科等效加總');
        }
        var diffStr = st.diffScore === null ? '—' : ((st.diffScore >= 0 ? '+' : '') + st.diffScore);
        var mStr = st.stdMargin === null ? '—' : ((st.stdMargin >= 0 ? '+' : '') + st.stdMargin);
        return (
          '<tr class="' + (st.isBottleneck ? 'is-bottleneck' : '') + '">' +
            '<td>倍率 ×' + st.ratio + '</td>' +
            '<td>' + escapeHtml(st.subj_expr) + (st.isBottleneck ? ' <span style="color:#b45309">（瓶頸）</span>' : '') + '</td>' +
            '<td>' + (tr.valid ? tr.rawScore : '未考') + '</td>' +
            '<td>' + (tr.valid ? tr.equivalentScore : '—') + (methodLabel ? ' <small style="color:#64748b">(' + methodLabel + ')</small>' : '') + '</td>' +
            '<td>' + st.cutoffScore + '</td>' +
            '<td>' + diffStr + '</td>' +
            '<td>' + mStr + '</td>' +
          '</tr>'
        );
      }).join('');

      var tieNote = '';
      if (yd.tieDetail) {
        tieNote = '<div style="margin-top:4px;font-size:12.5px;color:' + (yd.tieDetail.passed ? '#0f766e' : '#b91c1c') + '">' +
          '超額篩選：' + escapeHtml(yd.tieDetail.subj_expr) +
          (yd.tieDetail.cutoffScore !== null
            ? '（等效 ' + yd.tieDetail.equivalentScore + ' / 門檻 ' + yd.tieDetail.cutoffScore + '，' + (yd.tieDetail.passed ? '通過' : '未過，扣 ' + yd.tieDetail.penaltyApplied) + '）'
            : '（資料未詳載）') +
          '</div>';
      }

      var adjText = yd.adjustedMargin !== null
        ? '年度調整後邊際：<strong>' + (yd.adjustedMargin >= 0 ? '+' : '') + yd.adjustedMargin + '</strong>'
        : '無法計算';

      return (
        '<div>' +
          '<p class="detail-block-title">' + yd.year + ' 學年度逐關換算對照（' + adjText + '）</p>' +
          '<div class="table-scroll">' +
            '<table class="detail-table">' +
              '<thead><tr><th>關卡倍率</th><th>篩選科目</th><th>116 原分</th><th>' + yd.year + ' 等效級分</th><th>歷年門檻</th><th>級分差</th><th>標準化邊際</th></tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
          tieNote +
        '</div>'
      );
    }).join('');

    if (!histTables) {
      histTables = '<p class="meta-pill" style="display:inline-block">尚無歷年篩選標準可供對照。</p>';
    }

    return (
      '<details class="dept-details">' +
        '<summary>展開逐關換算明細與歷年對照</summary>' +
        '<div class="dept-details-body">' +
          renderCriteriaVisualPanel(item.dept, item, { compact: false }) +
          '<div class="criteria-tie-note"><strong>超額篩選比序：</strong>' + escapeHtml(item.dept.tie_breaker_order || '依 116 簡章（主表未載明）') + '</div>' +
          histTables +
          renderThreeYearHistoryHtml(item, { inDrawer: false }) +
        '</div>' +
      '</details>'
    );
  }

  function renderResultsList(list) {
    var container = el('deptResultsList');
    var shown = list.slice(0, visibleLimit);
    el('resultsCountLabel').textContent = '共 ' + list.length + ' 個校系' +
      (list.length > shown.length ? '（目前顯示前 ' + shown.length + ' 筆）' : '');

    var formulaHintEl = el('resultsFormulaHint');
    if (formulaHintEl) {
      formulaHintEl.textContent = state.filters.showHidden
        ? '（已含高風險／未過 · 異動與前三層重疊計算）'
        : '（不含高風險／未過 · 異動與前三層重疊計算）';
    }
    var noExamBar = el('noExamReminderBar');
    if (noExamBar) noExamBar.hidden = !state.filters.onlyNoExam;

    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state">沒有符合條件的校系，請試著放寬篩選條件或切換其他分頁。</div>';
      return;
    }

    var cardsHtml = shown.map(function (item) {
      var d = item.dept;
      var inWish = state.wishlistCodes.indexOf(d.dept_code) !== -1;
      var wishIndex = inWish ? state.wishlistCodes.indexOf(d.dept_code) + 1 : 0;
      var marginText = formatMarginText(item.finalMargin);

      var changeBadge = '';
      var changeBox = '';
      if (item.changeInfo.isChanged) {
        var dirMeta = getChangeAlertMeta(item.changeInfo);
        changeBadge = '<span class="change-dir-pill ' + dirMeta.cls + '">' + dirMeta.icon + ' ' + escapeHtml(dirMeta.shortLabel) + '</span>';
        var ul = item.changeInfo.reasons.map(function (r) { return '<li>' + escapeHtml(r) + '</li>'; }).join('');
        changeBox = '<div class="change-alert ' + dirMeta.cls + '">' +
          '<strong>' + dirMeta.icon + ' ' + escapeHtml(dirMeta.title) + '：</strong>' +
          '<ul>' + ul + '</ul></div>';
      }

      var hasEncyc = !!(Encyclopedia && Encyclopedia.getIndexEntry(d.dept_code));
      var encEntry = Encyclopedia ? Encyclopedia.getIndexEntry(d.dept_code) : null;
      var specialBadgeHtml = renderSpecialTrackBadgeHtml(d, encEntry);

      var expMatch = (Exploration && typeof Exploration.matchDeptExploration === 'function')
        ? Exploration.matchDeptExploration(d, state.exploration)
        : null;
      var expBadgeHtml = '';
      if (expMatch) {
        var expCls = 'meta-pill explore-badge' +
          (expMatch.kind === 'explore' ? ' is-explore' : (expMatch.kind === 'interest_secondary' ? ' is-secondary' : ''));
        expBadgeHtml = '<span class="' + expCls + '" title="' + escapeHtml(expMatch.tooltip) + '">' + escapeHtml(expMatch.label) + '</span>';
      }

      var thresholdText = formatThresholdSummary(item);

      var isNoExam = Engine.isNoOnSiteExam(d);

      return (
        '<article class="dept-card tier-' + item.tier + '">' +
          '<div class="dept-card-top">' +
            '<div class="dept-title-wrap">' +
              '<div class="dept-badges">' +
                '<span class="tier-badge ' + item.tier + '">' + item.tierMeta.icon + ' ' + escapeHtml(item.tierMeta.label) + '</span>' +
                changeBadge +
                specialBadgeHtml +
                expBadgeHtml +
                '<span class="meta-pill">' + escapeHtml(d.public_private) + ' · ' + escapeHtml(d.region) + '</span>' +
                '<span class="meta-pill">' + escapeHtml(d.study_group) + '</span>' +
                (d.special_flag ? '<span class="meta-pill special">特殊組：' + escapeHtml(d.special_flag) + '</span>' : '') +
                (item.anyTieTriggered ? '<span class="meta-pill tie">歷年曾超額篩選</span>' : '') +
              '</div>' +
              '<h3 class="dept-name">' + escapeHtml(d.school_name) + ' ' + escapeHtml(d.dept_name) +
                '<span class="dept-school-code">#' + escapeHtml(d.dept_code) + '</span></h3>' +
            '</div>' +
            '<div class="dept-action-col no-print">' +
              '<span class="margin-pill" title="' + MARGIN_TOOLTIP + '">' + marginText + '</span>' +
              '<div class="dept-card-actions-row">' +
                '<button type="button" class="btn btn-ghost wishlist-toggle-btn" data-open-detail="' + escapeHtml(d.dept_code) + '" title="查看科系詳情、分組差異與未來職業">' +
                  (hasEncyc ? '<span class="encyc-dot" aria-hidden="true"></span>' : '') + '科系詳情' +
                '</button>' +
                '<button type="button" class="btn ' + (inWish ? 'wishlist-toggle-btn is-selected' : 'btn-secondary wishlist-toggle-btn') + '" data-toggle-wish="' + escapeHtml(d.dept_code) + '">' +
                  (inWish ? '✓ 已選志願 #' + wishIndex : '+ 加入志願') +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="dept-info-line">' +
            '<span>' + escapeHtml(formatQuotaText(d, item.changeInfo.quotaDiffPct)) + '</span>' +
            '<span>二階日期：' + escapeHtml(formatExamDate(d)) +
              (isNoExam ? '<em class="no-exam-pill">免到場／自由參加</em>' : '') +
            '</span>' +
            '<span class="dept-threshold-tag' + (item.avgThreshold === null ? ' is-missing' : '') + '">' + escapeHtml(thresholdText) + '</span>' +
          '</div>' +
          '<div class="dept-bottleneck">' + escapeHtml(item.bottleneckSummary) + '</div>' +
          changeBox +
          buildDetailsHtml(item) +
        '</article>'
      );
    }).join('');

    var pagerHtml = '';
    if (list.length > shown.length) {
      pagerHtml =
        '<div class="load-more-bar no-print">' +
          '<button type="button" class="btn btn-secondary" id="btnLoadMore">載入更多校系（還有 ' + (list.length - shown.length) + ' 筆）</button>' +
          (list.length <= 500
            ? '<button type="button" class="btn btn-ghost" id="btnShowAllResults">顯示全部 ' + list.length + ' 筆</button>'
            : '') +
        '</div>';
    }

    container.innerHTML = cardsHtml + pagerHtml;

    container.querySelectorAll('[data-toggle-wish]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        toggleWishlist(btn.getAttribute('data-toggle-wish'));
      });
    });
    container.querySelectorAll('[data-open-detail]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openDeptDetail(btn.getAttribute('data-open-detail'));
      });
    });
    var moreBtn = el('btnLoadMore');
    if (moreBtn) {
      moreBtn.addEventListener('click', function () {
        visibleLimit += PAGE_SIZE;
        renderResultsList(list);
      });
    }
    var allBtn = el('btnShowAllResults');
    if (allBtn) {
      allBtn.addEventListener('click', function () {
        visibleLimit = list.length;
        renderResultsList(list);
      });
    }
  }

  function getChangeAlertMeta(changeInfo) {
    var dir = (changeInfo && changeInfo.direction) || (changeInfo && changeInfo.isBlocking ? 'structural' : 'neutral');
    switch (dir) {
      case 'favorable':
        return { cls: 'favorable', icon: '↗', shortLabel: '利多變寬', title: '利多變寬提醒（保留落點供參考）' };
      case 'strict':
        return { cls: 'strict', icon: '↘', shortLabel: '風險變嚴', title: '風險變嚴提醒（門檻可能略升）' };
      case 'mixed':
        return { cls: 'mixed', icon: '⇄', shortLabel: '利弊互見', title: '條件利弊互見提醒' };
      case 'structural':
        return { cls: 'blocking structural', icon: '◇', shortLabel: '改科目／無歷年', title: '改科目／無歷年（無法直接套用舊分數）' };
      default:
        return { cls: 'neutral', icon: '△', shortLabel: '微調／其他', title: '制度微調提醒（須核對簡章）' };
    }
  }

  function renderChangeDirBar(filteredAll) {
    var bar = el('changeDirBar');
    if (!bar) return;
    var activeDir = state.filters.changeDirection || '';
    var show = state.activeTab === 'changed' || !!activeDir || !!state.filters.onlyChanged;
    if (!show) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }

    var cntAll = 0;
    var cntFav = 0;
    var cntStrict = 0;
    var cntMixed = 0;
    var cntNeutral = 0;
    var cntStruct = 0;
    filteredAll.forEach(function (it) {
      var ci = it.changeInfo;
      if (!ci || !ci.isChanged) return;
      cntAll += 1;
      var dir = ci.direction || (ci.isStructural ? 'structural' : 'neutral');
      if (dir === 'structural') cntStruct += 1;
      else if (dir === 'favorable') cntFav += 1;
      else if (dir === 'strict') cntStrict += 1;
      else if (dir === 'mixed') cntMixed += 1;
      else cntNeutral += 1;
    });

    var buttons = [
      { key: '', cls: '', label: '全部異動', count: cntAll },
      { key: 'favorable', cls: 'favorable', label: '↗ 利多變寬', count: cntFav },
      { key: 'strict', cls: 'strict', label: '↘ 風險變嚴', count: cntStrict },
      { key: 'mixed', cls: 'mixed', label: '⇄ 利弊互見', count: cntMixed },
      { key: 'neutral', cls: 'neutral', label: '△ 微調／其他', count: cntNeutral },
      { key: 'structural', cls: 'structural', label: '◇ 改科目／無歷年', count: cntStruct }
    ];

    bar.hidden = false;
    bar.innerHTML =
      '<span class="change-dir-label">異動方向：</span>' +
      buttons.map(function (b) {
        var isAct = activeDir === b.key;
        return '<button type="button" class="change-dir-btn ' + b.cls + (isAct ? ' is-active' : '') + '" data-change-dir="' + b.key + '" aria-pressed="' + (isAct ? 'true' : 'false') + '">' +
          escapeHtml(b.label) + ' <span class="change-dir-count">' + b.count + '</span></button>';
      }).join('');

    bar.querySelectorAll('[data-change-dir]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('data-change-dir') || '';
        state.filters.changeDirection = (next === state.filters.changeDirection && next !== '') ? '' : next;
        visibleLimit = PAGE_SIZE;
        renderActiveFiltersBar();
        Storage.saveState(state);
        updateTabsAndResults(filteredAll);
      });
    });
  }

  function updateTabsAndResults(filteredAll) {
    el('tierTabs').querySelectorAll('.tab-btn').forEach(function (btn) {
      var isAct = btn.getAttribute('data-tab') === state.activeTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    renderChangeDirBar(filteredAll);

    var activeDir = state.filters.changeDirection || '';
    var list = filteredAll.filter(function (item) {
      if (activeDir) {
        var ci = item.changeInfo;
        if (!ci || !ci.isChanged) return false;
        var itemDir = ci.direction || (ci.isStructural ? 'structural' : 'neutral');
        if (itemDir !== activeDir) return false;
      }
      switch (state.activeTab) {
        case 'dream': return item.tier === 'dream';
        case 'stable': return item.tier === 'stable';
        case 'safe': return item.tier === 'safe';
        case 'changed': return item.changeInfo.isChanged;
        case 'unqualified': return item.tier === 'high_risk' || item.tier === 'unqualified';
        default:
          return state.filters.showHidden
            ? true
            : (item.tier === 'dream' || item.tier === 'stable' || item.tier === 'safe' || item.tier === 'changed');
      }
    });

    list = Engine.sortResults(list, state.sortBy || 'smart');
    renderResultsList(list);
  }

  /* ---------- 6 志願排序與撞期檢查 ---------- */
  function syncWishlistButtonsInPlace() {
    var btns = document.querySelectorAll('[data-toggle-wish]');
    btns.forEach(function (btn) {
      var code = btn.getAttribute('data-toggle-wish');
      var wIdx = state.wishlistCodes.indexOf(code);
      var inWish = wIdx !== -1;
      btn.classList.toggle('is-selected', inWish);
      btn.classList.toggle('btn-secondary', !inWish);
      btn.textContent = inWish ? ('✓ 已選志願 #' + (wIdx + 1)) : '+ 加入志願';
    });
  }

  function toggleWishlist(code) {
    var idx = state.wishlistCodes.indexOf(code);
    if (idx !== -1) {
      state.wishlistCodes.splice(idx, 1);
      showToast('已從志願清單移除', 'info');
    } else {
      if (state.wishlistCodes.length >= Wishlist.MAX_WISHLIST) {
        showToast('個人申請最多只能填報 6 個志願，請先移除一個再加入。', 'warn');
        return;
      }
      state.wishlistCodes.push(code);
      showToast('已加入志願清單（' + state.wishlistCodes.length + '/6）', 'success');
    }
    Storage.saveState(state);
    // 原地更新按鈕與右側志願面板，避免重建左側列表造成頁面跳動或失去捲動位置
    syncWishlistButtonsInPlace();
    renderWishlistPanels();
  }

  function moveWishlistItem(idx, delta) {
    var target = idx + delta;
    if (target < 0 || target >= state.wishlistCodes.length) return;
    var tmp = state.wishlistCodes[idx];
    state.wishlistCodes[idx] = state.wishlistCodes[target];
    state.wishlistCodes[target] = tmp;
    Storage.saveState(state);
    renderWishlistPanels();
  }

  function renderExplorationFitHtml(fit) {
    if (!fit) return '';
    return '<div class="health-exp-fit"><strong>✦ 探索吻合分佈：</strong>' + escapeHtml(fit.text) + '</div>';
  }

  function buildWishlistInnerHtml(items, health, conflictResult) {
    var expFit = (Exploration && typeof Exploration.summarizeWishlistFit === 'function')
      ? Exploration.summarizeWishlistFit(items, state.exploration)
      : null;
    var healthHtml =
      '<div class="health-box ' + health.status + '">' +
        '<strong>組合健康度：' + escapeHtml(health.label) + '</strong>' +
        '<ul>' + health.tips.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') + '</ul>' +
        renderExplorationFitHtml(expFit) +
        renderSpecialTrackWishlistNoteHtml(items) +
      '</div>';

    var listHtml = items.length === 0
      ? '<li class="empty-state" style="padding:16px">尚未勾選志願校系</li>'
      : items.map(function (item, i) {
          var d = item.dept;
          return (
            '<li class="wish-item">' +
              '<div class="wish-rank">' + (i + 1) + '</div>' +
              '<div>' +
                '<div class="wish-name">' + escapeHtml(d.school_name) + ' ' + escapeHtml(d.dept_name) + '</div>' +
                '<div class="wish-meta">' + item.tierMeta.icon + ' ' + escapeHtml(item.tierMeta.short) + ' · ' + escapeHtml(formatExamDate(d)) +
                  '<button type="button" class="wish-detail-btn no-print" data-open-detail="' + escapeHtml(d.dept_code) + '">詳情</button>' +
                '</div>' +
              '</div>' +
              '<div class="wish-controls no-print">' +
                '<button type="button" class="icon-btn" data-move-wish="' + i + '" data-delta="-1" title="上移" ' + (i === 0 ? 'disabled' : '') + '>↑</button>' +
                '<button type="button" class="icon-btn" data-move-wish="' + i + '" data-delta="1" title="下移" ' + (i === items.length - 1 ? 'disabled' : '') + '>↓</button>' +
                '<button type="button" class="icon-btn" data-remove-wish="' + escapeHtml(d.dept_code) + '" title="移除">✕</button>' +
              '</div>' +
            '</li>'
          );
        }).join('');

    var exclAlerts = Wishlist.checkMutualExclusions(
      items.map(function (x) { return x.dept; }),
      Encyclopedia ? Encyclopedia.getIndex() : null
    );
    var exclHtml = exclAlerts.map(function (ex) {
      return '<div class="conflict-alert exclusion"><strong>' + ex.icon + ' ' + escapeHtml(ex.label) + '：</strong>' + escapeHtml(ex.message) + '</div>';
    }).join('');

    var alertsHtml = exclHtml;
    if (items.length < 2) {
      alertsHtml += '<div class="conflict-neutral">選擇 2 個以上志願後，自動檢查二階日期撞期與分組互斥。</div>';
    } else if (conflictResult.conflicts.length === 0) {
      alertsHtml += '<div class="conflict-ok">✓ 目前志願之間無二階甄試撞期或重疊！</div>';
    } else {
      alertsHtml += conflictResult.conflicts.map(function (cf) {
        return '<div class="conflict-alert ' + cf.level + '"><strong>' + cf.icon + ' ' + escapeHtml(cf.label) + '：</strong>' + escapeHtml(cf.message) + '</div>';
      }).join('');
    }

    var timelineHtml = conflictResult.timeline.map(function (t) {
      return '<li class="timeline-item ' + (t.noExam ? 'no-exam' : '') + '">' +
        '<span class="timeline-date">' + escapeHtml(t.dateLabel) + '</span>' +
        '<span>' + escapeHtml(t.dept.school_name) + ' ' + escapeHtml(t.dept.dept_name) + '（' + escapeHtml(t.dept.region) + '）</span>' +
      '</li>';
    }).join('');

    return {
      healthHtml: healthHtml,
      listHtml: listHtml,
      alertsHtml: alertsHtml,
      timelineHtml: timelineHtml
    };
  }

  function bindWishlistButtons(rootEl) {
    rootEl.querySelectorAll('[data-move-wish]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        moveWishlistItem(Number(btn.getAttribute('data-move-wish')), Number(btn.getAttribute('data-delta')));
      });
    });
    rootEl.querySelectorAll('[data-remove-wish]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        toggleWishlist(btn.getAttribute('data-remove-wish'));
      });
    });
    rootEl.querySelectorAll('[data-open-detail]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openDeptDetail(btn.getAttribute('data-open-detail'));
      });
    });
  }

  function renderWishlistPanels() {
    // 濾除已不在目前資料庫中的代碼
    state.wishlistCodes = state.wishlistCodes.filter(function (c) { return !!evalByCode[c]; });
    var items = state.wishlistCodes.map(function (c) { return evalByCode[c]; });
    var health = Wishlist.assessPortfolioHealth(items);
    var conflictResult = Wishlist.checkExamConflicts(items.map(function (x) { return x.dept; }));
    var exclAlerts = Wishlist.checkMutualExclusions(
      items.map(function (x) { return x.dept; }),
      Encyclopedia ? Encyclopedia.getIndex() : null
    );
    var parts = buildWishlistInnerHtml(items, health, conflictResult);

    el('wishlistCounterLabel').textContent = '已選 ' + items.length + ' / 6 志願';
    el('mobileWishlistCount').textContent = String(items.length);
    var totalConflicts = conflictResult.hardCount + conflictResult.softCount;
    var hasAnyConflict = totalConflicts > 0 || exclAlerts.length > 0;
    el('mobileConflictDot').hidden = !hasAnyConflict;

    // 頂部即時撞期快報徽章（0–1 志願不顯示；2 志願以上即時顯示狀態）
    var conflictBadge = el('wishlistConflictBadge');
    if (conflictBadge) {
      conflictBadge.classList.remove('is-ok', 'is-warn', 'is-danger');
      if (items.length < 2) {
        conflictBadge.hidden = true;
        conflictBadge.textContent = '';
      } else if (!hasAnyConflict) {
        conflictBadge.hidden = false;
        conflictBadge.classList.add('is-ok');
        conflictBadge.textContent = '✓ 無撞期';
        conflictBadge.title = '目前志願無二階撞期或互斥，點擊查看時間軸';
      } else if (conflictResult.hardCount > 0 || exclAlerts.length > 0) {
        conflictBadge.hidden = false;
        conflictBadge.classList.add('is-danger');
        var firstConflict = conflictResult.conflicts.find(function (c) { return c.level === 'hard' || c.level === 'soft'; });
        var firstDate = firstConflict ? formatConflictShortDate(firstConflict.dateA) : '';
        if (totalConflicts > 0 && exclAlerts.length > 0) {
          var datePrefix = firstDate ? (firstDate + ' ') : '';
          conflictBadge.textContent = '⚠ ' + datePrefix + (totalConflicts > 1 ? '等撞期(' + totalConflicts + ')' : '撞期') + '·互斥 ' + exclAlerts.length + ' · 查看 ↓';
        } else if (totalConflicts > 0) {
          conflictBadge.textContent = firstDate
            ? ('⚠ ' + firstDate + (totalConflicts > 1 ? ' 等撞期 (' + totalConflicts + ')' : ' 撞期') + ' · 查看 ↓')
            : ('⚠ 撞期 ' + totalConflicts + ' · 查看 ↓');
        } else {
          conflictBadge.textContent = '⚠ 互斥 ' + exclAlerts.length + ' · 查看 ↓';
        }
        conflictBadge.title = '點擊平滑捲動至二階撞期與時間軸';
      } else {
        conflictBadge.hidden = false;
        conflictBadge.classList.add('is-warn');
        var firstWarnConflict = conflictResult.conflicts.find(function (c) { return c.level === 'hard' || c.level === 'soft'; });
        var firstWarnDate = firstWarnConflict ? formatConflictShortDate(firstWarnConflict.dateA) : '';
        conflictBadge.textContent = firstWarnDate
          ? ('⚠ ' + firstWarnDate + (totalConflicts > 1 ? ' 等重疊 (' + totalConflicts + ')' : ' 重疊') + ' · 查看 ↓')
          : ('⚠ 撞期 ' + totalConflicts + ' · 查看 ↓');
        conflictBadge.title = '點擊平滑捲動至二階撞期與時間軸';
      }
    }

    el('portfolioHealthBox').outerHTML = parts.healthHtml.replace('class="health-box', 'id="portfolioHealthBox" class="health-box');
    el('wishlistItemsContainer').innerHTML = parts.listHtml;
    el('conflictAlertsContainer').innerHTML = parts.alertsHtml;
    el('timelineContainer').innerHTML = parts.timelineHtml;
    bindWishlistButtons(el('wishlistItemsContainer'));

    // 底部快速導覽列顯示與警示樣式
    var quickNav = el('wishlistQuickNav');
    var jumpTimelineBtn = el('btnWishlistJumpTimeline');
    if (jumpTimelineBtn) {
      jumpTimelineBtn.classList.toggle('has-alert', items.length >= 2 && hasAnyConflict);
    }
    if (quickNav) {
      quickNav.hidden = items.length < 2;
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(updateWishlistScrollState);
    } else {
      updateWishlistScrollState();
    }

    // 同步手機 Bottom Sheet 內的志願內容
    var mount = el('mobileWishlistMount');
    mount.innerHTML =
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="btn btn-secondary btn-sm" id="mBtnRecommendOrder">套用推薦排序</button>' +
        '<button type="button" class="btn btn-ghost btn-sm btn-danger-text" id="mBtnClearWishlist">清空志願</button>' +
      '</div>' +
      parts.healthHtml +
      '<ol class="wishlist-items">' + parts.listHtml + '</ol>' +
      '<p class="wishlist-concept-tip">💡 一階報名 6 校系不分順序；推薦排序先依「入學門檻高→低」排列，6 月二階放榜登記志願序時，請務必改依「最想念的順序」排列（切勿將保底校放第 1 志願）。</p>' +
      '<div class="conflict-section"><h3 class="sub-heading">二階甄試撞期與時間軸</h3>' +
        parts.alertsHtml + '<ul class="timeline-list">' + parts.timelineHtml + '</ul></div>';
    bindWishlistButtons(mount);

    var mRec = el('mBtnRecommendOrder');
    if (mRec) mRec.addEventListener('click', applyRecommendOrder);
    var mClr = el('mBtnClearWishlist');
    if (mClr) mClr.addEventListener('click', confirmClearWishlist);

    // 同步列印頁首摘要
    updatePrintMetaInfo(items);
  }

  function updatePrintMetaInfo(items) {
    var metaEl = el('printMetaInfo');
    if (!metaEl) return;
    var list = items || state.wishlistCodes.map(function (c) { return evalByCode[c]; }).filter(Boolean);
    var settings = (dataset && dataset.settings) || {};
    var isProv = String(settings.gsat_116_provisional || '').toLowerCase() === 'true';
    var dataVer = (dataset && dataset.meta && dataset.meta.data_version) || '-';
    metaEl.textContent =
      '列印日期：' + new Date().toLocaleDateString('zh-TW') +
      '｜已選志願：' + list.length + ' / ' + Wishlist.MAX_WISHLIST +
      '｜資料版本：' + dataVer + (isProv ? '（暫沿 115 五標與累計表試算）' : '');
  }

  /* ---------- 專屬 6 志願 A4 列印報告 ---------- */
  function buildPrintScoreStripHtml() {
    var cells = Engine.SUBJECT_ORDER.map(function (subj) {
      var val = state.scores[subj];
      var pct = lastEval && lastEval.userPercentiles ? lastEval.userPercentiles[subj] : null;
      var tag = getStandardTag(subj, val);
      var hasVal = val !== null && val !== undefined;
      return (
        '<div class="print-score-item' + (hasVal ? '' : ' is-empty') + '">' +
          '<div class="print-score-subj">' + escapeHtml(subj) +
            (tag ? '<span class="print-score-std">' + escapeHtml(tag) + '</span>' : '') +
          '</div>' +
          '<div class="print-score-val">' + (hasVal ? (val + ' 級') : '未考') + '</div>' +
          '<div class="print-score-pct">' + (hasVal && pct !== null ? ('前 ' + pct + '%') : '—') + '</div>' +
        '</div>'
      );
    }).join('');

    var elVal = state.englishListening || '';
    cells +=
      '<div class="print-score-item' + (elVal ? '' : ' is-empty') + '">' +
        '<div class="print-score-subj">英聽<span class="print-score-std">等級</span></div>' +
        '<div class="print-score-val">' + (elVal ? (escapeHtml(elVal) + ' 級') : '未考') + '</div>' +
        '<div class="print-score-pct">檢定項目</div>' +
      '</div>';

    var settings = (dataset && dataset.settings) || {};
    var provNote = String(settings.gsat_116_provisional || '').toLowerCase() === 'true'
      ? '<p class="print-prov-note">註：116 學測尚未放榜，目前暫沿用 115 學年度大考中心五標與累計人數表作為跨年平移試算基準。</p>'
      : '';

    return '<div class="print-score-strip">' + cells + '</div>' + provNote;
  }

  function buildPrintDetailCardHtml(entry) {
    var item = entry.item;
    var d = item.dept;
    var detail = entry.detail;
    var marginText = formatMarginText(item.finalMargin);

    var trustBadgeHtml = '';
    if (detail) {
      var trust = Encyclopedia.getTrustMeta(detail.provenance.trust_level);
      trustBadgeHtml = '<span class="trust-badge ' + trust.key + '">' + trust.icon + ' ' + escapeHtml(trust.label) + '</span>';
    } else if (entry.detailStatus === 'unloaded') {
      trustBadgeHtml = '<span class="trust-badge category_general">尚未預載完整百科</span>';
    } else {
      trustBadgeHtml = '<span class="trust-badge needs_review">🟠 尚待建置白話百科</span>';
    }

    var reqChips = item.reqResult.checks.map(function (ck) {
      var userText = ck.userScore === null ? '未考' : ck.userScore;
      var reqText = (ck.subject === '英聽' || ck.requiredScore === '') ? ck.reqLabel : (ck.reqLabel + ' ' + ck.requiredScore);
      return '<span class="req-chip ' + (ck.passed ? 'pass' : 'fail') + '">' +
        (ck.passed ? '✓ ' : '✗ ') + escapeHtml(ck.subject) + '：' + escapeHtml(userText) + ' / 需 ' + escapeHtml(reqText) +
        '</span>';
    }).join('');
    if (!reqChips) reqChips = '<span class="meta-pill">無設定五標／英聽檢定</span>';

    var stage116Text = item.stages116.map(function (s) {
      return escapeHtml(s.subj_expr) + '（×' + s.ratio + '）';
    }).join(' → ');

    var changeHtml = '';
    var printChangeBadge = '';
    if (item.changeInfo.isChanged) {
      var pDir = getChangeAlertMeta(item.changeInfo);
      printChangeBadge = '<span class="change-dir-pill ' + pDir.cls + '">' + pDir.icon + ' ' + escapeHtml(pDir.shortLabel) + '</span>';
      changeHtml = '<div class="print-inline-alert ' + pDir.cls + '">' +
        '<strong>' + pDir.icon + ' ' + escapeHtml(pDir.title) + '：</strong>' +
        escapeHtml(item.changeInfo.reasons.join('；')) + '</div>';
    }

    var bodyHtml = '';
    if (detail) {
      var gi = detail.group_info || {};
      var specials = (detail.special_qualifications || []).slice();
      if (d.req_el) {
        var elLabel = '英聽' + d.req_el + '級檢定';
        if (specials.indexOf(elLabel) === -1) specials.push(elLabel);
      }

      var encIdxEntry = Encyclopedia ? Encyclopedia.getIndexEntry(d.dept_code) : null;
      var printSpecialBadge = renderSpecialTrackBadgeHtml(d, encIdxEntry);
      var printSpecialCard = renderSpecialTrackCardHtml(d, encIdxEntry, '');

      var groupHtml = '';
      if (gi.has_group || gi.enroll_restriction || (gi.sibling_codes && gi.sibling_codes.length > 0)) {
        var exclLine = (gi.mutual_exclusion_codes && gi.mutual_exclusion_codes.length > 0)
          ? '<div class="print-excl-line">🚫 ' + escapeHtml(gi.enroll_restriction || ('與代碼 ' + gi.mutual_exclusion_codes.join('、') + ' 互斥，限擇一組報名。')) + '</div>'
          : '';
        groupHtml =
          '<div class="print-sub-block print-group-block">' +
            '<div class="print-sub-title">分組差異與互斥條款提醒</div>' +
            exclLine +
            '<p><strong>官方 116 依據：</strong>' + escapeHtml(gi.official_basis || '依簡章規定') + '</p>' +
            '<p><strong>差異白話說明：</strong>' + escapeHtml(gi.difference_summary || '—') + '</p>' +
          '</div>';
      }

      var specialHtml = specials.length > 0
        ? '<div class="print-inline-meta"><strong>特殊資格：</strong>' +
            specials.map(function (s) { return '<span class="meta-pill special">' + escapeHtml(s) + '</span>'; }).join(' ') +
          '</div>'
        : '';

      var compareHtml = (detail.similar_comparisons && detail.similar_comparisons.length > 0)
        ? '<div class="print-sub-block"><div class="print-sub-title">容易搞混的科系比較</div>' +
            '<div class="print-compare-grid">' +
              detail.similar_comparisons.map(function (cp) {
                return '<div class="print-compare-item"><strong>VS ' + escapeHtml(cp.target) + '：</strong>' + escapeHtml(cp.difference) + '</div>';
              }).join('') +
            '</div></div>'
        : '';

      var traits = (detail.aptitude_and_prep && detail.aptitude_and_prep.traits) || [];
      var prep = (detail.aptitude_and_prep && detail.aptitude_and_prep.high_school_prep) || [];
      var careers = detail.career_paths || [];

      var sourcesClean = sanitizeProvenanceSources(detail.provenance && detail.provenance.sources);
      var sourcesText = sourcesClean.join('｜');

      bodyHtml =
        printSpecialCard +
        '<div class="print-positioning">「' + escapeHtml(detail.plain_positioning || '—') + '」</div>' +
        specialHtml +
        groupHtml +
        '<div class="print-sub-block"><div class="print-sub-title">核心課程關鍵字</div>' +
          '<div class="course-chips">' + (detail.core_courses || []).map(function (c) {
            return '<span class="course-chip">' + escapeHtml(c) + '</span>';
          }).join('') + '</div></div>' +
        compareHtml +
        '<div class="print-three-col">' +
          '<div class="print-mini-col"><strong>未來相關職業／產業</strong><ul>' +
            careers.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('') +
          '</ul></div>' +
          '<div class="print-mini-col"><strong>適合這樣的你</strong><ul>' +
            traits.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('') +
          '</ul></div>' +
          '<div class="print-mini-col"><strong>高中先備建議</strong><ul>' +
            prep.map(function (x) { return '<li>' + escapeHtml(x) + '</li>'; }).join('') +
          '</ul></div>' +
        '</div>' +
        '<div class="print-provenance">' +
          '資料來源：' + escapeHtml(sourcesText || '依 116 官方簡章') +
          (detail.provenance && detail.provenance.updated_at ? ('｜最後更新：' + escapeHtml(detail.provenance.updated_at)) : '') +
          '｜甄選會 116 官方簡章代碼：#' + escapeHtml(d.dept_code) +
        '</div>';
    } else {
      var noticeMsg = entry.detailStatus === 'unloaded'
        ? '此校系百科分片尚未預載（直接使用瀏覽器 Ctrl+P 觸發）。如需完整課程、分組與職涯解析，請改點頁面右上角「列印報告」按鈕自動預載後列印。'
        : '此校系尚未建置白話百科內容，已先呈現 116 官方主表之名額、檢定、倍率與二階日期摘要。';
      var fallbackSpecialCard = renderSpecialTrackCardHtml(d, Encyclopedia ? Encyclopedia.getIndexEntry(d.dept_code) : null, '');
      bodyHtml =
        fallbackSpecialCard +
        '<div class="print-inline-alert">' + escapeHtml(noticeMsg) + '</div>' +
        '<div class="print-sub-block"><div class="print-sub-title">116 官方分則摘要</div>' +
          '<p class="print-fallback-text">招生名額：' + escapeHtml(formatQuotaText(d, item.changeInfo.quotaDiffPct)) +
          '｜二階日期：' + escapeHtml(formatExamDate(d)) +
          '<br>甄選會 116 官方簡章代碼：#' + escapeHtml(d.dept_code) + '</p>' +
        '</div>';
    }

    return (
      '<article class="print-dept-card tier-' + item.tier + '">' +
        '<header class="print-dept-head">' +
          '<div class="print-dept-title-row">' +
            '<span class="print-rank-badge">' + entry.rank + '</span>' +
            '<div class="print-dept-heading">' +
              '<div class="print-dept-badges">' +
                '<span class="tier-badge ' + item.tier + '">' + item.tierMeta.icon + ' ' + escapeHtml(item.tierMeta.label) + '</span>' +
                printChangeBadge +
                renderSpecialTrackBadgeHtml(d, Encyclopedia ? Encyclopedia.getIndexEntry(d.dept_code) : null) +
                '<span class="meta-pill">' + escapeHtml(d.public_private) + ' · ' + escapeHtml(d.region) + '</span>' +
                '<span class="meta-pill">' + escapeHtml(d.study_group) + '</span>' +
                (d.special_flag ? '<span class="meta-pill special">特殊組：' + escapeHtml(d.special_flag) + '</span>' : '') +
                trustBadgeHtml +
              '</div>' +
              '<h3 class="print-dept-name">' + escapeHtml(d.school_name) + ' ' + escapeHtml(d.dept_name) +
                '<span class="dept-school-code">#' + escapeHtml(d.dept_code) + '</span></h3>' +
            '</div>' +
            '<div class="print-dept-margin">' +
              '<span class="margin-pill">' + escapeHtml(marginText) + '</span>' +
              '<span class="print-dept-date">' + escapeHtml(formatExamDate(d)) + '</span>' +
            '</div>' +
          '</div>' +
        '</header>' +
        renderCriteriaVisualPanel(d, item, { compact: true }) +
        renderPrintHistoryRefHtml(item) +
        '<div class="print-fact-bar">' +
          '<div><strong>超額比序：</strong>' + escapeHtml(d.tie_breaker_order || '依 116 簡章（主表未載明）') +
            '｜<strong>名額：</strong>' + escapeHtml(formatQuotaText(d, item.changeInfo.quotaDiffPct)) +
            '｜<strong>' + escapeHtml(formatThresholdSummary(item)) + '</strong>' +
            '｜<strong>落點瓶頸：</strong>' + escapeHtml(item.bottleneckSummary) + '</div>' +
        '</div>' +
        changeHtml +
        bodyHtml +
      '</article>'
    );
  }

  function renderPrintReport(detailsByCode, opts) {
    var bodyEl = el('printReportBody');
    if (!bodyEl) return null;
    var items = state.wishlistCodes.map(function (c) { return evalByCode[c]; }).filter(Boolean);
    updatePrintMetaInfo(items);

    var report = Wishlist.buildPrintReportData(items, detailsByCode || {}, Encyclopedia ? Encyclopedia.getIndex() : null, state.exploration);

    if (report.isEmpty) {
      bodyEl.innerHTML =
        buildPrintScoreStripHtml() +
        '<div class="print-empty-box">尚未加入任何志願校系。請先於主畫面加入 1～6 個志願，再點擊右上角「列印報告」按鈕產生專屬分析報告。</div>';
      return report;
    }

    var unloadedBanner = (opts && opts.fromCtrlP && report.hasUnloadedChunk)
      ? '<div class="print-inline-alert print-hint-banner">提示：偵測到您直接使用瀏覽器列印（Ctrl+P），部分志願校系之百科分片尚未預載，以下暫以 116 主表摘要呈現。建議改點頁面右上角「列印報告」按鈕，即可自動載入全部完整詳情。</div>'
      : '';

    var summaryRows = report.entries.map(function (en) {
      var item = en.item;
      var d = item.dept;
      var mText = item.finalMargin === null ? '—' : ((item.finalMargin >= 0 ? '+' : '') + item.finalMargin);
      var sumEncEntry = Encyclopedia ? Encyclopedia.getIndexEntry(d.dept_code) : null;
      var sumChangeTag = '';
      if (item.changeInfo && item.changeInfo.isChanged) {
        var sumDir = getChangeAlertMeta(item.changeInfo);
        sumChangeTag = '<span class="change-dir-pill ' + sumDir.cls + '">' + sumDir.icon + ' ' + escapeHtml(sumDir.shortLabel) + '</span>';
      }
      var sumSpecialTag = renderSpecialTrackBadgeHtml(d, sumEncEntry);
      var sumRiskTagsHtml = (sumChangeTag || sumSpecialTag)
        ? '<div class="print-td-tags">' + sumChangeTag + sumSpecialTag + '</div>'
        : '';
      return (
        '<tr>' +
          '<td class="col-rank">' + en.rank + '</td>' +
          '<td><strong>' + escapeHtml(d.school_name) + ' ' + escapeHtml(d.dept_name) + '</strong> <span class="dept-school-code">#' + escapeHtml(d.dept_code) + '</span>' +
            sumRiskTagsHtml +
            '<div class="print-td-sub">' + escapeHtml(d.public_private) + ' · ' + escapeHtml(d.region) + ' · ' + escapeHtml(d.study_group) + '</div></td>' +
          '<td class="col-tier"><span class="tier-badge ' + item.tier + '">' + item.tierMeta.icon + ' ' + escapeHtml(item.tierMeta.short) + '</span></td>' +
          '<td><strong>' + escapeHtml(mText) + '</strong>' +
            '<div class="print-td-sub">' + escapeHtml(formatThresholdSummary(item)) + '</div>' +
            '<div class="print-td-sub">' + escapeHtml(item.bottleneckSummary) + '</div></td>' +
          '<td class="col-num">' + escapeHtml(d.quota_116 != null ? (d.quota_116 + ' 人') : '未詳') + '</td>' +
          '<td class="col-date">' + escapeHtml(formatExamDate(d)) + '</td>' +
        '</tr>'
      );
    }).join('');

    var health = report.health;
    var healthHtml =
      '<div class="health-box ' + health.status + '">' +
        '<strong>組合健康度：' + escapeHtml(health.label) + '</strong>' +
        '<ul>' + health.tips.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') + '</ul>' +
        renderExplorationFitHtml(report.explorationFit) +
        renderSpecialTrackWishlistNoteHtml(items) +
      '</div>';

    var alertsParts = [];
    report.exclusionAlerts.forEach(function (ex) {
      alertsParts.push('<div class="conflict-alert exclusion"><strong>' + ex.icon + ' ' + escapeHtml(ex.label) + '：</strong>' + escapeHtml(ex.message) + '</div>');
    });
    if (report.total < 2) {
      alertsParts.push('<div class="conflict-neutral">目前僅選 1 個志願，無須比對同日撞期與互斥；加入 2 個以上志願後將自動檢核。</div>');
    } else if (report.conflicts.length === 0) {
      alertsParts.push('<div class="conflict-ok">✓ 目前已選志願之間無二階甄試同日撞期或趕場重疊！</div>');
    } else {
      report.conflicts.forEach(function (cf) {
        alertsParts.push('<div class="conflict-alert ' + cf.level + '"><strong>' + cf.icon + ' ' + escapeHtml(cf.label) + '：</strong>' + escapeHtml(cf.message) + '</div>');
      });
    }

    var timelineHtml = report.timeline.map(function (t) {
      return '<li class="timeline-item ' + (t.noExam ? 'no-exam' : '') + '">' +
        '<span class="timeline-date">' + escapeHtml(t.dateLabel) + '</span>' +
        '<span>' + escapeHtml(t.dept.school_name) + ' ' + escapeHtml(t.dept.dept_name) + '（' + escapeHtml(t.dept.region) + '）</span>' +
      '</li>';
    }).join('');

    var detailCardsHtml = report.entries.map(buildPrintDetailCardHtml).join('');

    bodyEl.innerHTML =
      buildPrintScoreStripHtml() +
      unloadedBanner +
      '<section class="print-section">' +
        '<h2 class="print-section-title">一、我的志願排序與組合健康度</h2>' +
        healthHtml +
        '<table class="print-summary-table">' +
          '<thead><tr><th>順位</th><th>校系名稱／代碼</th><th>落點</th><th>安全邊際與瓶頸摘要</th><th>名額</th><th>二階日期</th></tr></thead>' +
          '<tbody>' + summaryRows + '</tbody>' +
        '</table>' +
        '<p class="print-concept-tip">💡 一階報名 6 校系不分順序；推薦排序先依「入學門檻高→低」排列，6 月二階放榜登記志願序時，請務必改依「最想念的順序」排列（切勿將保底校放第 1 志願）。</p>' +
      '</section>' +
      '<section class="print-section print-section-conflicts">' +
        '<h2 class="print-section-title">二、二階撞期、分組互斥警示與時間軸</h2>' +
        alertsParts.join('') +
        '<ul class="timeline-list print-timeline">' + timelineHtml + '</ul>' +
      '</section>' +
      '<section class="print-section print-section-details">' +
        '<h2 class="print-section-title">三、各志願校系詳情解析（依志願 1～' + report.total + ' 依序呈現）</h2>' +
        '<div class="print-detail-list">' + detailCardsHtml + '</div>' +
      '</section>' +
      '<p class="print-footer-note">本報告由「116 學年度大學申請入學落點預測與志願排序」離線產生，僅供個人升學模擬參考；最終檢定、倍率、分組限制與二階日期請以大學甄選入學委員會公告之 116 學年度正式簡章為準。<br>列印小提醒：另存或分享 PDF 前，建議於列印設定取消勾選「頁首與頁尾」，避免印出本機檔案路徑。</p>';

    return report;
  }

  var isButtonPrinting = false;

  function prepareAndPrintReport() {
    var items = state.wishlistCodes.map(function (c) { return evalByCode[c]; }).filter(Boolean);
    if (items.length === 0) {
      showToast('請先加入至少 1 個志願校系，再列印分析報告', 'warn');
      return;
    }

    var printBtn = el('btnPrintReport');
    var failedCount = 0;
    if (printBtn) printBtn.disabled = true;
    showToast('正在預載志願校系百科詳情（列印設定建議取消勾選「頁首與頁尾」）…', 'info');

    var jobs = items.map(function (item) {
      var code = item.dept.dept_code;
      if (!Encyclopedia) return Promise.resolve({ code: code, detail: null });
      return Encyclopedia.loadDetail(code)
        .then(function (d) { return { code: code, detail: d }; })
        .catch(function () {
          failedCount += 1;
          return { code: code, detail: null };
        });
    });

    Promise.all(jobs).then(function (results) {
      var detailsMap = {};
      results.forEach(function (r) { detailsMap[r.code] = r.detail; });
      renderPrintReport(detailsMap, { fromCtrlP: false });
      if (failedCount > 0) {
        showToast('有 ' + failedCount + ' 個校系百科分片載入失敗，已自動回退為 116 主表摘要', 'warn');
      }
      if (printBtn) printBtn.disabled = false;
      isButtonPrinting = true;
      try {
        window.print();
      } finally {
        setTimeout(function () { isButtonPrinting = false; }, 100);
      }
    });
  }

  function applyRecommendOrder() {
    if (state.wishlistCodes.length < 2) {
      showToast('請先加入至少 2 個志願再進行推薦排序。', 'info');
      return;
    }
    var ordered = Wishlist.recommendOrder(state.wishlistCodes.map(function (c) { return evalByCode[c]; }));
    state.wishlistCodes = ordered.map(function (item) { return item.deptCode; });
    Storage.saveState(state);
    renderWishlistPanels();
    showToast('已依「夢幻 → 穩健 → 保底」分層與「入學門檻高→低」完成推薦排序（異動校系已依門檻穿插）。', 'success');
  }

  function confirmClearWishlist() {
    if (state.wishlistCodes.length === 0) return;
    openConfirm('清空志願清單', '確定要移除已選擇的全部 ' + state.wishlistCodes.length + ' 個志願嗎？', function () {
      state.wishlistCodes = [];
      Storage.saveState(state);
      recalculateAndRender();
      showToast('已清空志願清單', 'info');
    });
  }

  /* ---------- 主重算（含純 JS lastEval 快取：僅分數或資料包異動時才重跑 Engine.evaluateAll） ---------- */
  function buildEvalSignature() {
    var scoreKey = Engine.SUBJECT_ORDER.map(function (s) {
      var v = state.scores[s];
      return (v === null || v === undefined) ? '-' : String(v);
    }).join(',');
    var metaVer = (dataset && dataset.meta && dataset.meta.data_version) || '';
    var deptLen = (dataset && dataset.departments && dataset.departments.length) || 0;
    return metaVer + '|' + deptLen + '|' + scoreKey + '|' + (state.englishListening || '');
  }

  function recalculateAndRender() {
    var sig = buildEvalSignature();
    if (!lastEval || lastEvalSignature !== sig || lastEvalDatasetRef !== dataset) {
      lastEval = Engine.evaluateAll(
        { scores: state.scores, englishListening: state.englishListening },
        dataset
      );
      evalByCode = {};
      lastEval.results.forEach(function (r) { evalByCode[r.deptCode] = r; });
      lastEvalSignature = sig;
      lastEvalDatasetRef = dataset;
    }

    renderPercentileSummary();
    // 統計卡片與分頁數字先排除 changeDirection 篩選，避免切換方向篩選時主層級數字跳零
    var baseFilters = Object.assign({}, state.filters, { changeDirection: '' });
    var statsSource = lastEval.results.filter(function (it) {
      if (!Engine.matchesFilters(it, baseFilters)) return false;
      if (SpecialTracks && baseFilters.specialTrackMode && baseFilters.specialTrackMode !== 'all') {
        var d = it && it.dept ? it.dept : it;
        var entry = (Encyclopedia && d && d.dept_code) ? Encyclopedia.getIndexEntry(d.dept_code) : null;
        if (!SpecialTracks.matchesSpecialTrackFilter(d, baseFilters.specialTrackMode, entry)) return false;
      }
      return true;
    });
    renderStats(statsSource);
    renderExplorationStatusBar();
    renderExplorationPanel();
    updateTabsAndResults(statsSource);
    renderWishlistPanels();
  }

  /* ---------- 右側志願面板獨立捲動與快速跳轉 ---------- */
  function updateWishlistScrollState() {
    var scrollBody = el('wishlistScrollBody');
    var panel = el('wishlistPanel');
    var quickNav = el('wishlistQuickNav');
    if (!scrollBody || !panel) return;
    var card = panel.querySelector('.wishlist-card');
    if (!card) return;
    var hasOverflow = scrollBody.scrollHeight > scrollBody.clientHeight + 8;
    if (quickNav && hasOverflow) {
      quickNav.hidden = false;
    }
    card.classList.toggle('has-scroll-top', scrollBody.scrollTop > 4);
    card.classList.toggle('has-scroll-bottom', hasOverflow && (scrollBody.scrollTop + scrollBody.clientHeight < scrollBody.scrollHeight - 4));
  }

  function scrollWishlistToTop() {
    var scrollBody = el('wishlistScrollBody');
    if (!scrollBody) return;
    scrollBody.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function scrollWishlistToTimeline() {
    var scrollBody = el('wishlistScrollBody');
    var target = el('wishlistConflictSection');
    if (!scrollBody || !target) return;
    var offset = target.offsetTop - scrollBody.offsetTop - 8;
    scrollBody.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' });
  }

  function bindWishlistPanelNav() {
    var scrollBody = el('wishlistScrollBody');
    if (scrollBody) {
      scrollBody.addEventListener('scroll', updateWishlistScrollState, { passive: true });
    }
    window.addEventListener('resize', updateWishlistScrollState, { passive: true });
    var badge = el('wishlistConflictBadge');
    if (badge) badge.addEventListener('click', scrollWishlistToTimeline);
    var btnTop = el('btnWishlistJumpTop');
    if (btnTop) btnTop.addEventListener('click', scrollWishlistToTop);
    var btnTl = el('btnWishlistJumpTimeline');
    if (btnTl) btnTl.addEventListener('click', scrollWishlistToTimeline);
  }

  /* ---------- 生涯探索導航面板互動 ---------- */
  function renderExplorationStatusBar() {
    renderActiveFiltersBar();
  }

  function renderExplorationPanel() {
    if (!Exploration) return;
    var ex = Exploration.normalizeExploration(state.exploration);
    state.exploration = ex;

    var rec = Exploration.getRecommendedGroups(ex);
    var active = Exploration.hasActiveExploration(ex);

    // 摘要標籤
    var metaEl = el('explorationSummaryMeta');
    if (metaEl) {
      var parts = [];
      if (ex.hollandCodes.length > 0) parts.push('興趣 ' + ex.hollandCodes.join(''));
      else if (ex.flatProfile) parts.push('平坦型');
      if (ex.aptitudes.length > 0) parts.push('性向 ' + ex.aptitudes.length + ' 項');
      if (ex.explorationGroups.length > 0) parts.push('探索 ' + ex.explorationGroups.length + ' 學群');
      metaEl.textContent = parts.length > 0 ? parts.join(' · ') : '未設定';
      metaEl.classList.toggle('is-active', active);
    }
    var exploreBtn = el('btnToggleExploration');
    if (exploreBtn) {
      exploreBtn.classList.toggle('has-active', active);
    }
    syncExplorationToggleLabel();

    // Holland 代碼區
    var orderEl = el('expHollandOrder');
    if (orderEl) {
      if (ex.hollandCodes.length === 0) {
        orderEl.textContent = '已選代碼：尚未選取（可依序點選 1～3 碼）';
      } else {
        var rankLabels = ['主碼', '次碼', '輔碼'];
        orderEl.textContent = '已選代碼：' + ex.hollandCodes.map(function (c, i) {
          return rankLabels[i] + ' ' + c + '（' + Exploration.HOLLAND_META[c].name + '）';
        }).join(' → ');
      }
    }

    var hollandGrid = el('expHollandGrid');
    if (hollandGrid) {
      var rLabels = ['主碼', '次碼', '輔碼'];
      hollandGrid.innerHTML = Exploration.HOLLAND_CODES.map(function (code) {
        var m = Exploration.HOLLAND_META[code];
        var idx = ex.hollandCodes.indexOf(code);
        var sel = idx !== -1;
        return (
          '<button type="button" class="exp-holland-btn' + (sel ? ' is-selected' : '') + '" data-exp-holland="' + code + '" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
            '<div class="exp-holland-head">' +
              '<span class="exp-holland-code">' + code + ' ' + escapeHtml(m.name) + '</span>' +
              (sel ? '<span class="exp-holland-rank">' + (idx + 1) + ' ' + rLabels[idx] + '</span>' : '') +
            '</div>' +
            '<span class="exp-holland-desc">' + escapeHtml(m.desc) + '</span>' +
          '</button>'
        );
      }).join('');
      hollandGrid.querySelectorAll('[data-exp-holland]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          toggleHollandCode(btn.getAttribute('data-exp-holland'));
        });
      });
    }

    var flatCb = el('expFlatProfile');
    if (flatCb) flatCb.checked = !!ex.flatProfile;

    // 多元性向優勢區
    var aptGrid = el('expAptitudeGrid');
    if (aptGrid) {
      aptGrid.innerHTML = Exploration.APTITUDE_DIMENSIONS.map(function (dim) {
        var checked = ex.aptitudes.indexOf(dim.key) !== -1;
        return (
          '<label class="exp-apt-item' + (checked ? ' is-checked' : '') + '">' +
            '<input type="checkbox" data-exp-apt="' + escapeHtml(dim.key) + '"' + (checked ? ' checked' : '') + '>' +
            '<span class="exp-apt-label"><strong>' + escapeHtml(dim.key) + '</strong><span>' + escapeHtml(dim.hint) + '</span></span>' +
          '</label>'
        );
      }).join('');
      aptGrid.querySelectorAll('[data-exp-apt]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          toggleAptitude(cb.getAttribute('data-exp-apt'), cb);
        });
      });
    }

    // 大學學系探索量表（高三直通）
    var groupGrid = el('expGroupGrid');
    if (groupGrid) {
      groupGrid.innerHTML = Exploration.STUDY_GROUPS.map(function (g) {
        var checked = ex.explorationGroups.indexOf(g) !== -1;
        return (
          '<button type="button" class="filter-chip' + (checked ? ' is-exp-selected' : '') + '" data-exp-group="' + escapeHtml(g) + '" aria-pressed="' + (checked ? 'true' : 'false') + '">' +
            (checked ? '✦ ' : '') + escapeHtml(g) +
          '</button>'
        );
      }).join('');
      groupGrid.querySelectorAll('[data-exp-group]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          toggleExplorationGroup(btn.getAttribute('data-exp-group'));
        });
      });
    }

    // ✦ 綜合探索分析結果卡片
    var resBox = el('expResultBox');
    if (resBox) {
      if (!active) {
        resBox.hidden = true;
        resBox.innerHTML = '';
      } else {
        var allEvalItems = (lastEval && Array.isArray(lastEval.results)) ? lastEval.results : [];
        var scoresEntered = Exploration.hasUserScores(state.scores);
        var targetGroupList = rec.primaryGroups.concat(rec.secondaryGroups);
        var groupStats = Exploration.computeGroupBreakdown(allEvalItems, targetGroupList);

        var sourceChips = [];
        if (ex.hollandCodes.length > 0) sourceChips.push('興趣 ' + ex.hollandCodes.join(''));
        if (ex.flatProfile) sourceChips.push('平坦型');
        if (ex.aptitudes.length > 0) sourceChips.push('性向 ' + ex.aptitudes.length + ' 項');
        if (ex.explorationGroups.length > 0) sourceChips.push('探索 ' + ex.explorationGroups.length + ' 學群');

        function renderGroupBtn(g, isPrimary) {
          var st = groupStats[g] || { total: 0, fitCount: 0 };
          var countLabel = scoresEntered
            ? (st.fitCount > 0 ? ('穩健/安全 ' + st.fitCount + ' 系') : ('共 ' + st.total + ' 系'))
            : ('共 ' + st.total + ' 系');
          var titleText = scoresEntered
            ? (g + '：共 ' + st.total + ' 系（穩健 ' + (st.stable || 0) + '／安全 ' + (st.safe || 0) + '／夢幻 ' + (st.dream || 0) + '），點擊直接篩選並捲動至結果區')
            : (g + '：共 ' + st.total + ' 系，點擊直接篩選並捲動至結果區');
          return (
            '<button type="button" class="exp-group-btn ' + (isPrimary ? 'is-primary' : 'is-secondary') + '" data-exp-filter-group="' + escapeHtml(g) + '" title="' + escapeHtml(titleText) + '">' +
              '<span class="exp-gb-name">' + escapeHtml(g) + '</span>' +
              '<span class="exp-gb-count">' + escapeHtml(countLabel) + '</span>' +
            '</button>'
          );
        }

        var bodySections = [];

        if (rec.primaryGroups.length > 0 || rec.secondaryGroups.length > 0) {
          var grpHtml = '';
          if (rec.primaryGroups.length > 0) {
            grpHtml +=
              '<div class="exp-result-section">' +
                '<div class="exp-sub-label"><span>核心推薦學群</span><span class="exp-sub-hint">點選單一學群可直接篩選並跳至結果區</span></div>' +
                '<div class="exp-group-btn-row">' +
                  rec.primaryGroups.map(function (g) { return renderGroupBtn(g, true); }).join('') +
                '</div>' +
              '</div>';
          }
          if (rec.secondaryGroups.length > 0) {
            grpHtml +=
              '<div class="exp-result-section">' +
                '<div class="exp-sub-label"><span>延伸潛力學群</span></div>' +
                '<div class="exp-group-btn-row">' +
                  rec.secondaryGroups.map(function (g) { return renderGroupBtn(g, false); }).join('') +
                '</div>' +
              '</div>';
          }
          bodySections.push(grpHtml);
        }

        if (rec.warnings.length > 0 || rec.insights.length > 0) {
          bodySections.push(
            '<div class="exp-advice-box">' +
              (rec.warnings.length > 0
                ? '<ul class="exp-warning-list">' + rec.warnings.map(function (w) { return '<li>' + escapeHtml(w) + '</li>'; }).join('') + '</ul>'
                : '') +
              (rec.insights.length > 0
                ? '<ul class="exp-insight-list">' + rec.insights.map(function (ins) { return '<li>' + escapeHtml(ins) + '</li>'; }).join('') + '</ul>'
                : '') +
            '</div>'
          );
        }

        // 代表探索校系快覽（4～6 張小卡，僅點擊時才延遲載入百科分片）
        var sampleRes = Exploration.pickSampleDepartments(allEvalItems, ex, {
          hasScores: scoresEntered,
          limit: 6,
          encIndex: Encyclopedia ? Encyclopedia.getIndex() : null
        });
        if (sampleRes.items.length > 0) {
          var sampleCardsHtml = sampleRes.items.map(function (s) {
            var d = s.dept;
            var tierChip = (sampleRes.hasScores && s.tierMeta)
              ? '<span class="tier-badge ' + escapeHtml(s.tier) + '">' + s.tierMeta.icon + ' ' + escapeHtml(s.tierMeta.short) + '</span>'
              : '';
            return (
              '<button type="button" class="exp-sample-card" data-exp-open-detail="' + escapeHtml(d.dept_code) + '" title="點擊開啟科系詳情">' +
                '<div class="exp-sample-top">' +
                  tierChip +
                  '<span class="meta-pill">' + escapeHtml(s.matchedGroup) + '</span>' +
                '</div>' +
                '<div class="exp-sample-name">' + escapeHtml(d.school_name) + ' ' + escapeHtml(d.dept_name) + '</div>' +
                '<div class="exp-sample-foot">' +
                  '<span>' + escapeHtml(d.public_private) + ' · ' + escapeHtml(d.region) + '</span>' +
                  '<span class="exp-sample-cta">看詳情 →</span>' +
                '</div>' +
              '</button>'
            );
          }).join('');

          bodySections.push(
            '<div class="exp-result-section">' +
              '<div class="exp-sub-label"><span>代表探索校系快覽（' + sampleRes.items.length + ' 校系）</span><span class="exp-sub-hint">點擊卡片可開啟科系詳情</span></div>' +
              (!sampleRes.hasScores ? '<div class="exp-samples-note">輸入學測級分即可顯示你的落點層級</div>' : '') +
              '<div class="exp-samples-grid">' + sampleCardsHtml + '</div>' +
            '</div>'
          );
        }

        resBox.hidden = false;
        resBox.innerHTML =
          '<div class="exp-result-head">' +
            '<span class="exp-result-head-title">✦ 綜合探索分析結果</span>' +
            '<div class="exp-result-sources">' +
              sourceChips.map(function (c) { return '<span class="exp-src-chip">' + escapeHtml(c) + '</span>'; }).join('') +
            '</div>' +
          '</div>' +
          '<div class="exp-result-body">' + bodySections.join('') + '</div>';

        resBox.querySelectorAll('[data-exp-filter-group]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            applySingleExplorationGroup(btn.getAttribute('data-exp-filter-group'));
          });
        });
        resBox.querySelectorAll('[data-exp-open-detail]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            openDeptDetail(btn.getAttribute('data-exp-open-detail'));
          });
        });
      }
    }

    var applyBtn = el('btnApplyExplorationGroups');
    if (applyBtn) {
      applyBtn.disabled = rec.primaryGroups.length === 0 && rec.secondaryGroups.length === 0;
    }
    var clearBtn = el('btnClearExploration');
    if (clearBtn) {
      clearBtn.disabled = !active;
    }
  }

  function applySingleExplorationGroup(group) {
    if (!group || filterOptions.studyGroups.indexOf(group) === -1) return;
    state.filters.studyGroupsInclude = [group];
    state.filters.studyGroupsExclude = state.filters.studyGroupsExclude.filter(function (g) {
      return g !== group;
    });
    renderAllFilterChips();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
    showToast('已篩選學群「' + group + '」', 'success');

    var target = el('activeFiltersBar');
    if (!target || target.hidden) target = el('tierTabs');
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function toggleHollandCode(code) {
    var ex = Exploration.normalizeExploration(state.exploration);
    var idx = ex.hollandCodes.indexOf(code);
    if (idx !== -1) {
      ex.hollandCodes.splice(idx, 1);
    } else {
      if (ex.hollandCodes.length >= Exploration.MAX_HOLLAND) {
        showToast('興趣代碼最多選取 3 碼，請先點選取消其中一碼再更換。', 'warn');
        return;
      }
      ex.hollandCodes.push(code);
    }
    state.exploration = ex;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function toggleAptitude(dimKey, checkboxEl) {
    var ex = Exploration.normalizeExploration(state.exploration);
    var idx = ex.aptitudes.indexOf(dimKey);
    if (checkboxEl.checked) {
      if (idx === -1) {
        if (ex.aptitudes.length >= Exploration.MAX_APTITUDES) {
          checkboxEl.checked = false;
          showToast('多元性向優勢建議勾選 2～3 項最突出者（最多 3 項）。', 'warn');
          return;
        }
        ex.aptitudes.push(dimKey);
      }
    } else if (idx !== -1) {
      ex.aptitudes.splice(idx, 1);
    }
    state.exploration = ex;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function toggleExplorationGroup(group) {
    var ex = Exploration.normalizeExploration(state.exploration);
    var idx = ex.explorationGroups.indexOf(group);
    if (idx !== -1) ex.explorationGroups.splice(idx, 1);
    else ex.explorationGroups.push(group);
    state.exploration = ex;
    Storage.saveState(state);
    recalculateAndRender();
  }

  function applyExplorationToFilters() {
    if (!Exploration) return;
    var rec = Exploration.getRecommendedGroups(state.exploration);
    var target = (rec.primaryGroups.length > 0 ? rec.primaryGroups : rec.secondaryGroups).filter(function (g) {
      return filterOptions.studyGroups.indexOf(g) !== -1;
    });
    if (target.length === 0) {
      showToast('請先選取興趣代碼或學系探索學群，再套用到學群篩選。', 'warn');
      return;
    }
    state.filters.studyGroupsInclude = target.slice();
    state.filters.studyGroupsExclude = state.filters.studyGroupsExclude.filter(function (g) {
      return target.indexOf(g) === -1;
    });
    renderAllFilterChips();
    visibleLimit = PAGE_SIZE;
    Storage.saveState(state);
    recalculateAndRender();
    showToast('已套用 ' + target.length + ' 個推薦學群至篩選器：' + target.join('、'), 'success');
  }

  function syncExplorationToggleLabel() {
    var panel = el('explorationPanel');
    var btn = el('btnToggleExploration');
    var lbl = el('explorationToggleLabel');
    if (!panel || !lbl || !Exploration) return;
    var isOpen = !panel.hidden;
    if (btn) {
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btn.classList.toggle('is-open', isOpen);
    }
    if (isOpen) {
      lbl.textContent = '收合 ▴';
    } else if (Exploration.hasActiveExploration(state.exploration)) {
      lbl.textContent = '編輯 ▾';
    } else {
      lbl.textContent = '展開 ▾';
    }
  }

  function syncFilterToggleLabel() {
    var panel = el('desktopFilterPanel');
    var btn = el('btnToggleFilter');
    var lbl = el('desktopFilterToggleLabel');
    if (!panel || !lbl) return;
    var isOpen = !panel.hidden;
    if (btn) {
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btn.classList.toggle('is-open', isOpen);
    }
    lbl.textContent = isOpen ? '收合 ▴' : '展開 ▾';
  }

  function bindExplorationEvents() {
    var panel = el('explorationPanel');
    var filterPanel = el('desktopFilterPanel');
    if (!panel || !Exploration) return;

    var btnExplore = el('btnToggleExploration');
    var btnFilter = el('btnToggleFilter');

    if (btnExplore) {
      btnExplore.addEventListener('click', function () {
        var willOpen = panel.hidden;
        panel.hidden = !willOpen;
        if (willOpen && filterPanel) {
          filterPanel.hidden = true;
        }
        syncExplorationToggleLabel();
        syncFilterToggleLabel();
      });
    }

    if (btnFilter && filterPanel) {
      btnFilter.addEventListener('click', function () {
        var willOpen = filterPanel.hidden;
        filterPanel.hidden = !willOpen;
        if (willOpen) {
          panel.hidden = true;
        }
        syncExplorationToggleLabel();
        syncFilterToggleLabel();
      });
    }

    panel.querySelectorAll('[data-exp-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-exp-tab');
        panel.querySelectorAll('[data-exp-tab]').forEach(function (b) {
          var isAct = b.getAttribute('data-exp-tab') === target;
          b.classList.toggle('is-active', isAct);
          b.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
        panel.querySelectorAll('[data-exp-panel]').forEach(function (p) {
          p.hidden = p.getAttribute('data-exp-panel') !== target;
        });
      });
    });

    var flatCb = el('expFlatProfile');
    if (flatCb) {
      flatCb.addEventListener('change', function () {
        var ex = Exploration.normalizeExploration(state.exploration);
        ex.flatProfile = !!flatCb.checked;
        state.exploration = ex;
        Storage.saveState(state);
        renderExplorationPanel();
        recalculateAndRender();
      });
    }

    var applyBtn = el('btnApplyExplorationGroups');
    if (applyBtn) applyBtn.addEventListener('click', applyExplorationToFilters);

    var clearBtn = el('btnClearExploration');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!Exploration.hasActiveExploration(state.exploration)) return;
        openConfirm('清除測驗結果', '確定要清除已填寫的興趣代碼、多元性向與學系探索學群嗎？', function () {
          state.exploration = Exploration.getDefaultExploration();
          Storage.saveState(state);
          renderExplorationPanel();
          recalculateAndRender();
          showToast('已清除測驗結果', 'info');
        });
      });
    }
  }

  /* ---------- 篩選雙向同步綁定 ---------- */
  function setClickMode(mode) {
    filterClickMode = mode;
    document.querySelectorAll('.mode-btn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-mode') === mode);
    });
  }

  function bindFilterEvents() {
    function bindPair(idA, idB, key, isCheckbox) {
      var a = el(idA);
      var b = el(idB);
      var isSearch = !isCheckbox && a.tagName !== 'SELECT';
      var evt = isCheckbox ? 'change' : (isSearch ? 'input' : 'change');
      function applyChange(src, dst) {
        var val = isCheckbox ? src.checked : src.value;
        state.filters[key] = val;
        if (isCheckbox) dst.checked = val;
        else dst.value = val;
        visibleLimit = PAGE_SIZE;
        renderActiveFiltersBar();
        Storage.saveState(state);
        recalculateAndRender();
      }
      function handler(src, dst) {
        if (isSearch) {
          if (keywordTimer) clearTimeout(keywordTimer);
          keywordTimer = setTimeout(function () { applyChange(src, dst); }, 150);
        } else {
          applyChange(src, dst);
        }
      }
      a.addEventListener(evt, function () { handler(a, b); });
      b.addEventListener(evt, function () { handler(b, a); });
    }

    bindPair('filterKeyword', 'mFilterKeyword', 'keyword', false);
    bindPair('filterExcludeKeyword', 'mFilterExcludeKeyword', 'excludeKeyword', false);
    bindPair('filterOnlyChanged', 'mFilterOnlyChanged', 'onlyChanged', true);
    bindPair('filterOnlyNoExam', 'mFilterOnlyNoExam', 'onlyNoExam', true);
    bindPair('filterShowHidden', 'mFilterShowHidden', 'showHidden', true);
    bindPair('filterSpecialTrackMode', 'mFilterSpecialTrackMode', 'specialTrackMode', false);

    document.querySelectorAll('.mode-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setClickMode(btn.getAttribute('data-mode'));
      });
    });

    document.querySelectorAll('[data-quick-group]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyQuickGroup(btn.getAttribute('data-quick-group'));
      });
    });

    document.querySelectorAll('[data-reset-dim]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        resetDimension(btn.getAttribute('data-reset-dim'));
      });
    });

    el('btnClearFilters').addEventListener('click', clearAllFilters);
    el('btnMobileClearFilters').addEventListener('click', clearAllFilters);
  }

  /* ---------- GAS 同步 ---------- */
  function syncGas(forceRefresh, customUrl) {
    var url = (customUrl !== undefined ? customUrl : el('gasUrlInput').value).trim();
    if (!url) {
      showToast('請先輸入 Google Apps Script Web App 網址。', 'warn');
      return;
    }
    showToast(forceRefresh ? '正在強制重新抓取 Google Sheets…' : '正在同步 Google Sheets…', 'info');
    Storage.fetchFromGas(url, forceRefresh)
      .then(function (data) {
        Storage.saveGasUrl(url);
        dataset = data;
        populateFilterOptions();
        syncFilterControlsFromState();
        renderDataSourceHeader();
        recalculateAndRender();
        showToast('同步完成！共載入 ' + data.departments.length + ' 個校系。', 'success');
      })
      .catch(function (err) {
        showToast('同步失敗（已保留目前資料）：' + err.message, 'error');
      });
  }

  /* ---------- 科系詳情抽屜／分組互跳／未建檔優雅回退／四技示範隔離 ---------- */
  function buildDeptFactSummaryHtml(dept) {
    var reqs = [];
    [['req_ch', '國'], ['req_en', '英'], ['req_ma', '數A'], ['req_mb', '數B'], ['req_so', '社'], ['req_sc', '自'], ['req_el', '英聽']].forEach(function (pair) {
      var v = dept[pair[0]];
      if (v) reqs.push(pair[1] + (pair[1] === '英聽' ? v + '級' : v + '標'));
    });
    var mults = [];
    for (var i = 1; i <= 5; i++) {
      var s = dept['m' + i + '_subj'];
      var r = dept['m' + i + '_ratio'];
      if (s && r !== '' && r !== undefined) mults.push(s + '×' + r);
    }
    return (
      '<div class="compare-card">' +
        '<strong>116 簡章客觀摘要：</strong><br>' +
        '招生名額：' + escapeHtml(dept.quota_116 != null ? dept.quota_116 + ' 人' : '未詳') +
        '｜二階日期：' + escapeHtml(formatExamDate(dept)) + '<br>' +
        '檢定標準：' + escapeHtml(reqs.length ? reqs.join('、') : '無五標／英聽檢定') + '<br>' +
        '篩選倍率：' + escapeHtml(mults.length ? mults.join(' → ') : '未詳') +
      '</div>'
    );
  }

  function closeDeptDetail() {
    el('deptDetailBackdrop').hidden = true;
  }

  function openDeptDetail(code) {
    if (!Encyclopedia || !code) return;
    var mainItem = evalByCode[code] || null;
    var mainDept = mainItem ? mainItem.dept : null;
    var idxEntry = Encyclopedia.getIndexEntry(code);

    el('deptDetailBackdrop').hidden = false;
    el('deptDetailBadges').innerHTML = '';
    el('deptDetailTitle').textContent = mainDept
      ? (mainDept.school_name + ' ' + mainDept.dept_name + ' #' + code)
      : (idxEntry ? (idxEntry.school_name + ' ' + idxEntry.dept_name + ' #' + code) : ('校系 #' + code));
    el('deptDetailBody').innerHTML = '<div class="empty-state" style="padding:20px">載入科系詳情中…</div>';
    el('deptDetailFooter').innerHTML = '';

    Encyclopedia.loadDetail(code)
      .then(function (detail) {
        if (!detail) {
          // 優雅回退：尚未建檔百科但存在於 116 主表
          var cacUrl = Encyclopedia.buildOfficialCacUrl(code);
          el('deptDetailBadges').innerHTML = '<span class="trust-badge needs_review">🟠 尚待建置白話百科</span>';
          el('deptDetailBody').innerHTML =
            (mainDept ? renderSpecialTrackCardHtml(mainDept, idxEntry, cacUrl) : '') +
            '<div class="drawer-notice needs_review"><strong>此校系尚未建置白話百科內容：</strong>目前先呈現 116 主表中的官方名額、檢定、倍率與二階日期摘要，完整修課與分組規定請點擊下方官方分則連結查閱。</div>' +
            (mainDept ? renderCriteriaVisualPanel(mainDept, mainItem, { compact: false }) + renderThreeYearHistoryHtml(mainItem, { inDrawer: true }) + buildDeptFactSummaryHtml(mainDept) : '<div class="empty-state">查無此代碼之主表資料。</div>');
          el('deptDetailFooter').innerHTML =
            (cacUrl ? '<a class="btn btn-primary btn-sm" href="' + escapeHtml(cacUrl) + '" target="_blank" rel="noopener noreferrer">開啟 116 官方校系分則 ↗</a>' : '<span></span>') +
            '<button type="button" class="btn btn-ghost btn-sm" id="btnFooterCloseDetail">關閉</button>';
          var fc = el('btnFooterCloseDetail');
          if (fc) fc.addEventListener('click', closeDeptDetail);
          return;
        }

        var isTechDemo = detail.channel === 'tech_4yr';
        var trust = Encyclopedia.getTrustMeta(detail.provenance.trust_level);
        var gi = detail.group_info;

        var badgeHtml = '<span class="trust-badge ' + trust.key + '">' + trust.icon + ' ' + escapeHtml(trust.label) + '</span>';
        if (isTechDemo) {
          badgeHtml += '<span class="tech-demo-badge">四技示範樣本（未納入 116 落點）</span>';
        } else if (mainDept) {
          badgeHtml += '<span class="meta-pill">' + escapeHtml(mainDept.public_private) + ' · ' + escapeHtml(mainDept.region) + '</span>';
        }
        el('deptDetailBadges').innerHTML = badgeHtml;
        el('deptDetailTitle').textContent = detail.school_name + ' ' + detail.dept_name + ' #' + detail.dept_code;

        var bodyParts = [];
        // 可信度提示條（非官方精準時強制醒目提示）
        bodyParts.push(
          '<div class="drawer-notice ' + trust.key + '"><strong>' + trust.icon + ' 資料層級提醒：</strong>' +
            escapeHtml(trust.notice) + '</div>'
        );

        // 一句話白話定位
        bodyParts.push(
          '<div class="positioning-card">「' + escapeHtml(detail.plain_positioning) + '」</div>'
        );

        // 圖像化雙層卡片：學測成績檢定標準 × 篩選倍率（僅一般大學 116 主表校系顯示）
        if (!isTechDemo && mainDept) {
          bodyParts.push(renderCriteriaVisualPanel(mainDept, mainItem, { compact: false }));
          bodyParts.push(renderThreeYearHistoryHtml(mainItem, { inDrawer: true }));
        }

        // 特殊資格提醒（整合百科與主表英聽／特殊標記）
        var specials = (detail.special_qualifications || []).slice();
        if (mainDept && mainDept.req_el) {
          var elLabel = '英聽' + mainDept.req_el + '級檢定';
          if (specials.indexOf(elLabel) === -1) specials.push(elLabel);
        }
        if (specials.length > 0) {
          bodyParts.push(
            '<div class="drawer-section"><h3 class="drawer-section-title">特殊資格與注意事項</h3>' +
              '<div class="course-chips">' + specials.map(function (s) {
                return '<span class="meta-pill special">' + escapeHtml(s) + '</span>';
              }).join('') + '</div></div>'
          );
        }

        // 分組需求與差異提醒（置頂醒目呈現，命中特殊招生組別時自動補上資格說明卡）
        var drawerCacUrl = detail.official_links.cac_detail_url || (isTechDemo ? '' : Encyclopedia.buildOfficialCacUrl(detail.dept_code));
        var drawerSpecialCard = (!isTechDemo && mainDept) ? renderSpecialTrackCardHtml(mainDept, idxEntry, drawerCacUrl) : '';
        if (gi.has_group || gi.enroll_restriction || (gi.sibling_codes && gi.sibling_codes.length > 0)) {
          var exclHtml = '';
          if (gi.mutual_exclusion_codes && gi.mutual_exclusion_codes.length > 0) {
            exclHtml = '<div class="excl-alert-box">🚫 ' +
              escapeHtml(gi.enroll_restriction || ('與代碼 ' + gi.mutual_exclusion_codes.join('、') + ' 互斥，限擇一組報名。')) +
              '</div>';
          }
          var sibBtns = '';
          if (gi.sibling_codes && gi.sibling_codes.length > 0) {
            sibBtns = '<div style="margin-top:4px"><strong>切換對照同校其他組別：</strong><div class="sibling-btns">' +
              gi.sibling_codes.map(function (sc) {
                var sDept = evalByCode[sc] ? evalByCode[sc].dept : null;
                var sIdx = Encyclopedia.getIndexEntry(sc);
                var sLabel = sDept ? sDept.dept_name : (sIdx ? sIdx.dept_name : ('#' + sc));
                var tag = sIdx ? '' : '（主表摘要）';
                return '<button type="button" class="btn btn-secondary btn-sm" data-switch-detail="' + escapeHtml(sc) + '">' +
                  escapeHtml(sLabel) + ' #' + escapeHtml(sc) + tag + '</button>';
              }).join('') + '</div></div>';
          }
          bodyParts.push(
            '<div class="drawer-section"><h3 class="drawer-section-title">⚠️ 分組需求與差異提醒</h3>' +
              drawerSpecialCard +
              '<div class="group-box">' +
                exclHtml +
                '<div><strong>官方 116 依據：</strong>' + escapeHtml(gi.official_basis) + '</div>' +
                '<div><strong>差異白話說明：</strong>' + escapeHtml(gi.difference_summary) + '</div>' +
                sibBtns +
              '</div></div>'
          );
        } else {
          bodyParts.push(
            '<div class="drawer-section"><h3 class="drawer-section-title">招生組別說明</h3>' +
              drawerSpecialCard +
              '<div class="compare-card"><strong>官方 116 依據：</strong>' + escapeHtml(gi.official_basis) +
              '<br>' + escapeHtml(gi.difference_summary) + '</div></div>'
          );
        }

        // 核心課程關鍵字
        bodyParts.push(
          '<div class="drawer-section"><h3 class="drawer-section-title">核心課程關鍵字</h3>' +
            '<div class="course-chips">' + detail.core_courses.map(function (c) {
              return '<span class="course-chip">' + escapeHtml(c) + '</span>';
            }).join('') + '</div></div>'
        );

        // 容易搞混的科系比一比
        bodyParts.push(
          '<div class="drawer-section"><h3 class="drawer-section-title">容易搞混的科系比一比</h3>' +
            detail.similar_comparisons.map(function (cp) {
              return '<div class="compare-card"><strong>VS ' + escapeHtml(cp.target) + '：</strong>' +
                escapeHtml(cp.difference) + '</div>';
            }).join('') + '</div>'
        );

        // 未來相關職業／產業
        bodyParts.push(
          '<div class="drawer-section"><h3 class="drawer-section-title">未來相關職業／產業</h3>' +
            '<ul class="career-list">' + detail.career_paths.map(function (cp) {
              return '<li>' + escapeHtml(cp) + '</li>';
            }).join('') + '</ul></div>'
        );

        // 適性特質與先備建議
        bodyParts.push(
          '<div class="drawer-section"><h3 class="drawer-section-title">適性特質與高中先備建議</h3>' +
            '<div class="two-col-mini">' +
              '<div class="mini-box"><strong>適合這樣的你</strong><ul class="bullet-list">' +
                detail.aptitude_and_prep.traits.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') +
              '</ul></div>' +
              '<div class="mini-box"><strong>高中可以怎麼準備</strong><ul class="bullet-list">' +
                detail.aptitude_and_prep.high_school_prep.map(function (p) { return '<li>' + escapeHtml(p) + '</li>'; }).join('') +
              '</ul></div>' +
            '</div></div>'
        );

        // 資料來源與更新日期
        var drawerSourcesClean = sanitizeProvenanceSources(detail.provenance && detail.provenance.sources);
        bodyParts.push(
          '<div class="provenance-meta">' +
            '<strong>資料來源：</strong>' + escapeHtml(drawerSourcesClean.join('｜') || '依 116 官方簡章') +
            '<br><strong>最後更新：</strong>' + escapeHtml(detail.provenance.updated_at) +
            (detail.provenance.notes ? '<br><strong>備註：</strong>' + escapeHtml(detail.provenance.notes) : '') +
          '</div>'
        );

        el('deptDetailBody').innerHTML = bodyParts.join('');
        el('deptDetailBody').querySelectorAll('[data-switch-detail]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            openDeptDetail(btn.getAttribute('data-switch-detail'));
          });
        });

        var officialUrl = detail.official_links.cac_detail_url || (isTechDemo ? '' : Encyclopedia.buildOfficialCacUrl(detail.dept_code));
        var inWish = state.wishlistCodes.indexOf(detail.dept_code) !== -1;
        el('deptDetailFooter').innerHTML =
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            (officialUrl
              ? '<a class="btn btn-secondary btn-sm" href="' + escapeHtml(officialUrl) + '" target="_blank" rel="noopener noreferrer">116 官方校系分則 ↗</a>'
              : '<span class="meta-pill">四技示範佔位碼（無 CAC 連結）</span>') +
            (!isTechDemo && mainDept
              ? '<button type="button" class="btn ' + (inWish ? 'btn-primary is-selected' : 'btn-primary') + ' btn-sm" id="btnDetailToggleWish">' +
                (inWish ? '✓ 已在志願中（點擊移除）' : '+ 加入 6 志願') + '</button>'
              : '') +
          '</div>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="btnFooterCloseDetail">關閉</button>';

        var fClose = el('btnFooterCloseDetail');
        if (fClose) fClose.addEventListener('click', closeDeptDetail);
        var fWish = el('btnDetailToggleWish');
        if (fWish) {
          fWish.addEventListener('click', function () {
            toggleWishlist(detail.dept_code);
            openDeptDetail(detail.dept_code);
          });
        }
      })
      .catch(function (err) {
        el('deptDetailBody').innerHTML = '<div class="drawer-notice needs_review">載入科系詳情失敗：' + escapeHtml(err.message) + '</div>';
      });
  }

  /* ---------- 初始化與全域事件 ---------- */
  function initEvents() {
    el('tierTabs').querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.activeTab = btn.getAttribute('data-tab');
        visibleLimit = PAGE_SIZE;
        Storage.saveState(state);
        updateTabsAndResults(lastEval.results.filter(matchesFilters));
      });
    });

    var sortSel = el('resultsSortSelect');
    if (sortSel) {
      sortSel.value = state.sortBy || 'smart';
      sortSel.addEventListener('change', function () {
        state.sortBy = sortSel.value || 'smart';
        visibleLimit = PAGE_SIZE;
        Storage.saveState(state);
        updateTabsAndResults(lastEval.results.filter(matchesFilters));
      });
    }

    el('btnPresetScience').addEventListener('click', function () {
      state.scores = Object.assign({}, PRESETS.science.scores);
      state.englishListening = PRESETS.science.englishListening;
      isDemoScoreActive = true;
      renderDemoScorePill();
      syncScoreControlsFromState();
      Storage.saveState(state);
      recalculateAndRender();
      showToast('已套用「自然組前段」示範級分', 'success');
    });

    el('btnPresetSocial').addEventListener('click', function () {
      state.scores = Object.assign({}, PRESETS.social.scores);
      state.englishListening = PRESETS.social.englishListening;
      isDemoScoreActive = true;
      renderDemoScorePill();
      syncScoreControlsFromState();
      Storage.saveState(state);
      recalculateAndRender();
      showToast('已套用「社會組前段」示範級分', 'success');
    });

    el('btnResetAll').addEventListener('click', function () {
      openConfirm('重設全部設定', '確定要將學測級分、篩選條件與 6 志願清單全部恢復為預設值嗎？', function () {
        state = Storage.getDefaultState();
        isDemoScoreActive = true;
        renderDemoScorePill();
        Storage.saveState(state);
        syncScoreControlsFromState();
        syncFilterControlsFromState();
        renderExplorationPanel();
        var sSel = el('resultsSortSelect');
        if (sSel) sSel.value = state.sortBy || 'smart';
        recalculateAndRender();
        showToast('已重設為預設示範值', 'info');
      });
    });

    el('btnRecommendOrder').addEventListener('click', applyRecommendOrder);
    el('btnClearWishlist').addEventListener('click', confirmClearWishlist);

    el('btnPrintReport').addEventListener('click', prepareAndPrintReport);

    // 使用者直接按 Ctrl+P 後援：同步讀取已快取分片立即渲染專屬報告
    window.addEventListener('beforeprint', function () {
      if (isButtonPrinting) return;
      var cachedMap = {};
      state.wishlistCodes.forEach(function (code) {
        if (evalByCode[code]) {
          cachedMap[code] = Encyclopedia ? Encyclopedia.getCachedDetail(code) : null;
        }
      });
      renderPrintReport(cachedMap, { fromCtrlP: true });
    });

    el('btnExportBackup').addEventListener('click', function () {
      var filename = Storage.exportBackup(state);
      showToast('已匯出備份檔：' + filename, 'success');
    });

    el('btnImportBackup').addEventListener('click', function () {
      el('importFileInput').click();
    });

    el('importFileInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      Storage.importBackup(file)
        .then(function (merged) {
          state = merged;
          isDemoScoreActive = matchesPreset(PRESETS.science) || matchesPreset(PRESETS.social);
          renderDemoScorePill();
          syncScoreControlsFromState();
          syncFilterControlsFromState();
          var sSel = el('resultsSortSelect');
          if (sSel) sSel.value = state.sortBy || 'smart';
          renderExplorationPanel();
          recalculateAndRender();
          showToast('已成功匯入備份檔！', 'success');
        })
        .catch(function (err) {
          showToast('匯入失敗：' + err.message, 'error');
        });
    });

    // 使用說明 Modal（保留靜態「首次必看」標籤方便公用電腦辨識；點開後該分頁暫停呼吸動畫避免持續干擾）
    var guideBtn = el('btnOpenGuide');
    try {
      if (guideBtn && sessionStorage.getItem(GUIDE_SEEN_KEY) === '1') {
        guideBtn.classList.remove('is-first-visit');
      }
    } catch (_) {}
    guideBtn.addEventListener('click', function () {
      guideBtn.classList.remove('is-first-visit');
      try { sessionStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch (_) {}
      openModal('guideModalBackdrop');
      var gotItBtn = el('btnGuideGotIt');
      if (gotItBtn) gotItBtn.focus();
    });

    // 使用說明圖解點擊放大檢視 Lightbox
    function openGuideLightbox(src, alt) {
      var bd = el('guideLightboxBackdrop');
      var img = el('guideLightboxImg');
      var cap = el('guideLightboxCaption');
      if (!bd || !img) return;
      img.src = src;
      img.alt = alt || '操作圖解';
      if (cap) cap.textContent = alt || '操作圖解';
      bd.hidden = false;
    }

    function closeGuideLightbox() {
      var bd = el('guideLightboxBackdrop');
      if (bd) bd.hidden = true;
    }

    document.querySelectorAll('[data-zoom-img]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openGuideLightbox(btn.getAttribute('data-zoom-img'), btn.getAttribute('data-zoom-alt'));
      });
    });

    var closeLbBtn = el('btnCloseLightbox');
    if (closeLbBtn) closeLbBtn.addEventListener('click', closeGuideLightbox);
    var lbBackdrop = el('guideLightboxBackdrop');
    if (lbBackdrop) {
      lbBackdrop.addEventListener('click', function (e) {
        if (e.target === lbBackdrop) closeGuideLightbox();
      });
    }

    function hasCustomStateForReset() {
      if (state.wishlistCodes && state.wishlistCodes.length > 0) return true;
      if (Exploration && Exploration.hasActiveExploration(state.exploration)) return true;
      var def = Storage.getDefaultState();
      var scoreDiff = Engine.SUBJECT_ORDER.some(function (s) {
        return (state.scores[s] !== null && state.scores[s] !== undefined) && state.scores[s] !== def.scores[s];
      }) || (state.englishListening && state.englishListening !== def.englishListening);
      if (scoreDiff) return true;
      var f = state.filters || {};
      return !!(f.keyword || f.excludeKeyword ||
        (f.studyGroupsInclude && f.studyGroupsInclude.length) ||
        (f.studyGroupsExclude && f.studyGroupsExclude.length) ||
        (f.publicPrivateInclude && f.publicPrivateInclude.length) ||
        (f.publicPrivateExclude && f.publicPrivateExclude.length) ||
        (f.regionsInclude && f.regionsInclude.length) ||
        (f.regionsExclude && f.regionsExclude.length) ||
        f.onlyChanged || f.changeDirection || f.onlyNoExam || f.showHidden);
    }

    function executeFullResetFromGuide() {
      state = Storage.getBlankState();
      isDemoScoreActive = false;
      renderDemoScorePill();
      Storage.saveState(state);
      visibleLimit = PAGE_SIZE;
      syncScoreControlsFromState();
      syncFilterControlsFromState();
      var sSel = el('resultsSortSelect');
      if (sSel) sSel.value = state.sortBy || 'smart';
      closeModal('guideModalBackdrop');
      recalculateAndRender();
      showToast('已全部重設（級分、篩選、探索與志願皆已清空），可以開始新的試算！', 'success');
    }

    var guideResetBtn = el('btnGuideResetAll');
    if (guideResetBtn) {
      guideResetBtn.addEventListener('click', function () {
        if (hasCustomStateForReset()) {
          openConfirm(
            '全部重設並開始',
            '確定要一次清空「學測級分與英聽、所有篩選條件、探索導航測驗結果與 6 志願清單」嗎？如需保留紀錄，請先取消並使用「匯出備份」。',
            executeFullResetFromGuide
          );
        } else {
          executeFullResetFromGuide();
        }
      });
    }

    // 資料來源 Modal
    el('btnOpenDataModal').addEventListener('click', function () {
      el('gasUrlInput').value = Storage.getGasUrl();
      renderDataSourceHeader();
      openModal('dataModalBackdrop');
    });
    el('btnSaveAndSyncGas').addEventListener('click', function () { syncGas(false); });
    el('btnForceSyncGas').addEventListener('click', function () { syncGas(true); });
    el('btnUseSampleData').addEventListener('click', function () {
      openConfirm('切回內建範本資料', '確定要清除已儲存的 GAS 網址與快取，並改用內建 116 學年度 2,008 校系資料嗎？', function () {
        Storage.saveGasUrl('');
        Storage.clearCachedDataset();
        el('gasUrlInput').value = '';
        dataset = NS.SAMPLE_DATA;
        populateFilterOptions();
        syncFilterControlsFromState();
        renderDataSourceHeader();
        recalculateAndRender();
        closeModal('dataModalBackdrop');
        showToast('已切換回內建範本資料', 'info');
      });
    });

    // 手機 Bottom Sheets
    el('btnMobileFilter').addEventListener('click', function () {
      el('filterSheetBackdrop').hidden = false;
    });
    el('btnMobileWishlist').addEventListener('click', function () {
      renderWishlistPanels();
      el('wishlistSheetBackdrop').hidden = false;
    });

    document.querySelectorAll('[data-close-sheet]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        el(btn.getAttribute('data-close-sheet')).hidden = true;
      });
    });
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });

    // 點擊遮罩關閉
    ['filterSheetBackdrop', 'wishlistSheetBackdrop', 'guideModalBackdrop', 'dataModalBackdrop', 'confirmModalBackdrop', 'deptDetailBackdrop'].forEach(function (id) {
      el(id).addEventListener('click', function (e) {
        if (e.target === el(id)) {
          if (id === 'confirmModalBackdrop') closeConfirm();
          else el(id).hidden = true;
        }
      });
    });

    el('btnCloseDeptDetail').addEventListener('click', closeDeptDetail);

    el('btnConfirmCancel').addEventListener('click', closeConfirm);
    el('btnConfirmOk').addEventListener('click', function () {
      var cb = confirmCallback;
      closeConfirm();
      if (cb) cb();
    });

    // 鍵盤支援：Esc 關閉（若放大圖解開啟則優先關閉圖解）、Enter 確認
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var lb = el('guideLightboxBackdrop');
        if (lb && !lb.hidden) {
          lb.hidden = true;
          return;
        }
        closeConfirm();
        closeModal('guideModalBackdrop');
        closeModal('dataModalBackdrop');
        closeDeptDetail();
        el('filterSheetBackdrop').hidden = true;
        el('wishlistSheetBackdrop').hidden = true;
      } else if (e.key === 'Enter' && !el('confirmModalBackdrop').hidden) {
        e.preventDefault();
        var cb = confirmCallback;
        closeConfirm();
        if (cb) cb();
      }
    });
  }

  function boot() {
    isDemoScoreActive = matchesPreset(PRESETS.science) || matchesPreset(PRESETS.social);
    populateFilterOptions();
    renderScoreInputs();
    renderDemoScorePill();
    syncFilterControlsFromState();
    bindFilterEvents();
    bindExplorationEvents();
    bindWishlistPanelNav();
    initEvents();
    syncExplorationToggleLabel();
    syncFilterToggleLabel();
    renderDataSourceHeader();
    recalculateAndRender();

    // 若快取的 GAS 資料版本落後於內建資料包，溫和提示使用者
    var outdatedInfo = Storage.getOutdatedGasCacheInfo && Storage.getOutdatedGasCacheInfo();
    if (outdatedInfo) {
      showToast(
        '偵測到舊版快取（' + outdatedInfo.cachedVersion + '），已自動採用較新的內建資料包（' + outdatedInfo.bundledVersion + '）；如需更新外部來源，可於頁尾「資料來源設定」重新同步。',
        'warn'
      );
    }

    // 若使用者先前已設定 GAS URL，背景靜默嘗試更新一次，失敗不打擾使用
    var savedUrl = Storage.getGasUrl();
    if (savedUrl) {
      Storage.fetchFromGas(savedUrl, false)
        .then(function (fresh) {
          if (Storage.isDatasetOutdated && Storage.isDatasetOutdated(fresh, NS.SAMPLE_DATA)) {
            showToast(
              '雲端 GAS 資料版本（' + ((fresh.meta && fresh.meta.data_version) || '-') + '）落後於內建資料包，已保留較新內建資料；請於試算表更新後至頁尾「資料來源設定」重新同步。',
              'warn'
            );
            return;
          }
          dataset = fresh;
          populateFilterOptions();
          syncFilterControlsFromState();
          renderDataSourceHeader();
          recalculateAndRender();
        })
        .catch(function () {
          // 優雅降級保留快取或內建範本
        });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
