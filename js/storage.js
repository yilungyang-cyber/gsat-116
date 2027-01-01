/**
 * 116 學年度大學申請入學 — 本機儲存、GAS JSON API 同步與備份匯入／匯出
 * 掛載命名空間：window.GSAT116.Storage
 *
 * 資安原則：學生個人級分與志願清單僅存於本機 localStorage，不傳送至任何外部伺服器。
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});

  // 固定鍵值（未來改版請勿任意更名以維護向後相容）
  var KEYS = {
    STATE: 'gsat116_state_v1',
    GAS_URL: 'gsat116_gas_url_v1',
    CACHED_DATA: 'gsat116_cached_data_v1'
  };

  function getDefaultFilters() {
    return {
      keyword: '',
      excludeKeyword: '',
      studyGroupsInclude: [],
      studyGroupsExclude: [],
      publicPrivateInclude: [],
      publicPrivateExclude: [],
      regionsInclude: [],
      regionsExclude: [],
      onlyChanged: false,
      changeDirection: '',
      onlyNoExam: false,
      specialTrackMode: 'all',
      showHidden: false
    };
  }

  function uniqueStrings(arr) {
    if (!Array.isArray(arr)) return [];
    var seen = {};
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var v = String(arr[i] == null ? '' : arr[i]).trim();
      if (v && !seen[v]) {
        seen[v] = true;
        out.push(v);
      }
    }
    return out;
  }

  /**
   * 正規化篩選條件並自動遷移舊版單選欄位（向後相容）
   */
  function normalizeFilters(raw) {
    var def = getDefaultFilters();
    var f = raw && typeof raw === 'object' ? raw : {};

    var sgInc = uniqueStrings(f.studyGroupsInclude);
    var sgExc = uniqueStrings(f.studyGroupsExclude);
    var ppInc = uniqueStrings(f.publicPrivateInclude);
    var ppExc = uniqueStrings(f.publicPrivateExclude);
    var rgInc = uniqueStrings(f.regionsInclude);
    var rgExc = uniqueStrings(f.regionsExclude);

    // 舊版單選字串自動遷移至對應 Include 陣列
    if (sgInc.length === 0 && typeof f.studyGroup === 'string' && f.studyGroup.trim()) {
      sgInc = [f.studyGroup.trim()];
    }
    if (ppInc.length === 0 && typeof f.publicPrivate === 'string' && f.publicPrivate.trim()) {
      ppInc = [f.publicPrivate.trim()];
    }
    if (rgInc.length === 0 && typeof f.region === 'string' && f.region.trim()) {
      rgInc = [f.region.trim()];
    }

    // 同一值不可同時存在 Include 與 Exclude（衝突時以 Exclude 優先）
    sgInc = sgInc.filter(function (v) { return sgExc.indexOf(v) === -1; });
    ppInc = ppInc.filter(function (v) { return ppExc.indexOf(v) === -1; });
    rgInc = rgInc.filter(function (v) { return rgExc.indexOf(v) === -1; });

    var stMode = 'all';
    if (NS.SpecialTracks && typeof NS.SpecialTracks.normalizeFilterMode === 'function') {
      stMode = NS.SpecialTracks.normalizeFilterMode(f.specialTrackMode);
    } else if (f.specialTrackMode === 'hide_restricted' || f.specialTrackMode === 'only_restricted') {
      stMode = f.specialTrackMode;
    }

    return {
      keyword: typeof f.keyword === 'string' ? f.keyword : def.keyword,
      excludeKeyword: typeof f.excludeKeyword === 'string' ? f.excludeKeyword : def.excludeKeyword,
      studyGroupsInclude: sgInc,
      studyGroupsExclude: sgExc,
      publicPrivateInclude: ppInc,
      publicPrivateExclude: ppExc,
      regionsInclude: rgInc,
      regionsExclude: rgExc,
      onlyChanged: !!f.onlyChanged,
      changeDirection: (['favorable', 'strict', 'mixed', 'neutral', 'structural'].indexOf(f.changeDirection) !== -1) ? f.changeDirection : '',
      onlyNoExam: !!f.onlyNoExam,
      specialTrackMode: stMode,
      showHidden: !!f.showHidden
    };
  }

  function getDefaultExplorationSafe() {
    if (NS.Exploration && typeof NS.Exploration.getDefaultExploration === 'function') {
      return NS.Exploration.getDefaultExploration();
    }
    return {
      hollandCodes: [],
      flatProfile: false,
      aptitudes: [],
      explorationGroups: []
    };
  }

  function normalizeExplorationSafe(raw) {
    if (NS.Exploration && typeof NS.Exploration.normalizeExploration === 'function') {
      return NS.Exploration.normalizeExploration(raw);
    }
    var def = getDefaultExplorationSafe();
    if (!raw || typeof raw !== 'object') return def;
    return {
      hollandCodes: uniqueStrings(raw.hollandCodes).slice(0, 3),
      flatProfile: !!raw.flatProfile,
      aptitudes: uniqueStrings(raw.aptitudes).slice(0, 3),
      explorationGroups: uniqueStrings(raw.explorationGroups)
    };
  }

  function getDefaultState() {
    return {
      scores: { '國': 13, '英': 14, '數A': 12, '數B': null, '社': null, '自': 13 },
      englishListening: 'A',
      filters: getDefaultFilters(),
      exploration: getDefaultExplorationSafe(),
      activeTab: 'all',
      sortBy: 'smart',
      wishlistCodes: []
    };
  }

  /**
   * 空白初始狀態（供「全部重設並開始」一次清空級分、篩選、探索結果與 6 志願）
   */
  function getBlankState() {
    return {
      scores: { '國': null, '英': null, '數A': null, '數B': null, '社': null, '自': null },
      englishListening: '',
      filters: getDefaultFilters(),
      exploration: getDefaultExplorationSafe(),
      activeTab: 'all',
      sortBy: 'smart',
      wishlistCodes: []
    };
  }

  function safeJsonParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function loadState() {
    var def = getDefaultState();
    var saved = safeJsonParse(localStorage.getItem(KEYS.STATE), null);
    if (!saved || typeof saved !== 'object') return def;

    var validSorts = ['smart', 'difficulty', 'margin', 'exam_date'];
    var sortBy = (typeof saved.sortBy === 'string' && validSorts.indexOf(saved.sortBy) !== -1) ? saved.sortBy : def.sortBy;

    return {
      scores: Object.assign({}, def.scores, saved.scores || {}),
      englishListening: typeof saved.englishListening === 'string' ? saved.englishListening : def.englishListening,
      filters: normalizeFilters(saved.filters),
      exploration: normalizeExplorationSafe(saved.exploration),
      activeTab: typeof saved.activeTab === 'string' ? saved.activeTab : def.activeTab,
      sortBy: sortBy,
      wishlistCodes: Array.isArray(saved.wishlistCodes) ? saved.wishlistCodes.slice(0, 6) : []
    };
  }

  function saveState(state) {
    try {
      localStorage.setItem(KEYS.STATE, JSON.stringify(state));
    } catch (_) {
      // 忽略私密瀏覽配額限制
    }
  }

  function getGasUrl() {
    return (localStorage.getItem(KEYS.GAS_URL) || '').trim();
  }

  function saveGasUrl(url) {
    var trimmed = String(url || '').trim();
    if (trimmed) {
      localStorage.setItem(KEYS.GAS_URL, trimmed);
    } else {
      localStorage.removeItem(KEYS.GAS_URL);
    }
  }

  function isValidDataset(data) {
    return !!(
      data &&
      typeof data === 'object' &&
      !data.error &&
      Array.isArray(data.departments) &&
      Array.isArray(data.benchmarks) &&
      Array.isArray(data.percentiles) &&
      Array.isArray(data.history)
    );
  }

  function loadCachedDataset() {
    var cached = safeJsonParse(localStorage.getItem(KEYS.CACHED_DATA), null);
    return isValidDataset(cached) ? cached : null;
  }

  function clearCachedDataset() {
    localStorage.removeItem(KEYS.CACHED_DATA);
  }

  var lastOutdatedGasInfo = null;

  /**
   * 比較兩個 data_version 字串（優先比較開頭 YYYY-MM-DD 日期，再比對 vN 數字與字典序）
   * 回傳：> 0 表示 a 較新；< 0 表示 a 較舊；0 表示相同
   */
  function compareDataVersions(verA, verB) {
    var a = String(verA || '').trim();
    var b = String(verB || '').trim();
    if (a === b) return 0;
    if (!a) return -1;
    if (!b) return 1;

    var da = a.match(/^(\d{4}-\d{2}-\d{2})/);
    var db = b.match(/^(\d{4}-\d{2}-\d{2})/);
    if (da && db) {
      if (da[1] !== db[1]) return da[1] > db[1] ? 1 : -1;
      var va = a.match(/v(\d+)\s*$/i);
      var vb = b.match(/v(\d+)\s*$/i);
      if (va && vb && Number(va[1]) !== Number(vb[1])) {
        return Number(va[1]) > Number(vb[1]) ? 1 : -1;
      }
    }
    return a.localeCompare(b);
  }

  function isDatasetOutdated(candidate, bundled) {
    if (!candidate || !bundled) return false;
    var cVer = (candidate.meta && candidate.meta.data_version) || '';
    var bVer = (bundled.meta && bundled.meta.data_version) || '';
    if (!bVer) return false;
    if (!cVer) return true;
    return compareDataVersions(cVer, bVer) < 0;
  }

  function getOutdatedGasCacheInfo() {
    return lastOutdatedGasInfo;
  }

  function getInitialDataset() {
    lastOutdatedGasInfo = null;
    var cached = loadCachedDataset();
    var bundled = NS.SAMPLE_DATA;
    if (cached && getGasUrl()) {
      if (isDatasetOutdated(cached, bundled)) {
        lastOutdatedGasInfo = {
          cachedVersion: (cached.meta && cached.meta.data_version) || '未標記版本',
          bundledVersion: (bundled && bundled.meta && bundled.meta.data_version) || '最新版'
        };
        return bundled;
      }
      return cached;
    }
    return bundled;
  }

  /**
   * 呼叫 GAS Web App 只讀 JSON API（附逾時保護與優雅降級）
   */
  function fetchFromGas(url, forceRefresh) {
    var base = String(url || '').trim();
    if (!base) {
      return Promise.reject(new Error('尚未填寫 GAS Web App URL'));
    }
    if (!/^https:\/\/script\.google\.com\//i.test(base) && !/^https:\/\//i.test(base)) {
      return Promise.reject(new Error('網址須為 HTTPS（Google Apps Script Web App 網址）'));
    }

    var targetUrl = base;
    if (forceRefresh) {
      targetUrl += (base.indexOf('?') === -1 ? '?' : '&') + 'refresh=1';
    }

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 18000) : null;

    return fetch(targetUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP 狀態碼錯誤：' + resp.status);
        return resp.json();
      })
      .then(function (data) {
        if (data && data.error) {
          throw new Error(data.message || 'GAS API 回傳錯誤');
        }
        if (!isValidDataset(data)) {
          throw new Error('回傳資料格式不符（缺少必要分頁欄位）');
        }
        try {
          localStorage.setItem(KEYS.CACHED_DATA, JSON.stringify(data));
        } catch (_) {
          // 若資料量龐大超過 localStorage 5MB 配額，仍正常回傳當次資料
        }
        return data;
      })
      .finally(function () {
        if (timer) clearTimeout(timer);
      });
  }

  function sanitizeFilename(name) {
    return String(name || 'backup').replace(/[\\/:*?"<>|]/g, '_');
  }

  function formatToday() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function exportBackup(state) {
    var payload = {
      schema: 'gsat116-backup-v1',
      exported_at: new Date().toISOString(),
      state: state
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    var filename = sanitizeFilename('gsat116-backup-' + formatToday() + '.json');
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return filename;
  }

  function importBackup(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('未選擇檔案'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var parsed = safeJsonParse(String(reader.result || ''), null);
        if (!parsed || typeof parsed !== 'object') {
          reject(new Error('無法解析 JSON 檔案'));
          return;
        }
        var state = parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;
        if (!state.scores || typeof state.scores !== 'object') {
          reject(new Error('備份檔缺少 scores 欄位，請確認是否為本工具匯出的 JSON 檔'));
          return;
        }
        var def = getDefaultState();
        var validSorts = ['smart', 'difficulty', 'margin', 'exam_date'];
        var sortBy = (typeof state.sortBy === 'string' && validSorts.indexOf(state.sortBy) !== -1) ? state.sortBy : def.sortBy;
        var merged = {
          scores: Object.assign({}, def.scores, state.scores),
          englishListening: typeof state.englishListening === 'string' ? state.englishListening : def.englishListening,
          filters: normalizeFilters(state.filters),
          exploration: normalizeExplorationSafe(state.exploration),
          activeTab: typeof state.activeTab === 'string' ? state.activeTab : def.activeTab,
          sortBy: sortBy,
          wishlistCodes: Array.isArray(state.wishlistCodes) ? state.wishlistCodes.slice(0, 6) : []
        };
        saveState(merged);
        resolve(merged);
      };
      reader.onerror = function () {
        reject(new Error('讀取檔案失敗'));
      };
      reader.readAsText(file, 'utf-8');
    });
  }

  NS.Storage = {
    KEYS: KEYS,
    getDefaultFilters: getDefaultFilters,
    normalizeFilters: normalizeFilters,
    normalizeExploration: normalizeExplorationSafe,
    getDefaultState: getDefaultState,
    getBlankState: getBlankState,
    loadState: loadState,
    saveState: saveState,
    getGasUrl: getGasUrl,
    saveGasUrl: saveGasUrl,
    loadCachedDataset: loadCachedDataset,
    clearCachedDataset: clearCachedDataset,
    compareDataVersions: compareDataVersions,
    isDatasetOutdated: isDatasetOutdated,
    getOutdatedGasCacheInfo: getOutdatedGasCacheInfo,
    getInitialDataset: getInitialDataset,
    fetchFromGas: fetchFromGas,
    exportBackup: exportBackup,
    importBackup: importBackup
  };
})(window);
