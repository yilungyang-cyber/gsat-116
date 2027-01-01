/**
 * 116 學年度大學申請入學 — 科系百科延遲載入器（支援 file:// 無 CORS 動態 script 載入）
 * 掛載命名空間：window.GSAT116.Encyclopedia
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});
  var chunkCache = {};      // chunkName -> { deptCode: entry }
  var chunkLoading = {};    // chunkName -> Promise

  // 依據本腳本自身 src 自動推算專案根目錄，確保 index.html 與 tests/*.html 皆可正確載入分片
  var BASE_PREFIX = (function () {
    var scripts = document.getElementsByTagName('script');
    for (var i = scripts.length - 1; i >= 0; i--) {
      var src = scripts[i].getAttribute('src') || '';
      if (src.indexOf('js/encyclopedia.js') !== -1) {
        return src.replace(/js\/encyclopedia\.js(?:\?.*)?$/, '');
      }
    }
    return '';
  })();

  var TRUST_META = {
    official_verified: {
      key: 'official_verified',
      icon: '🟢',
      label: '官方校系精準資料',
      notice: '本頁分組、名額、檢定或互斥規定已核對 116 學年度官方簡章分則；課程與職涯進路仍建議併參各系最新課表。'
    },
    category_general: {
      key: 'category_general',
      icon: '🟡',
      label: '學類通論參考',
      notice: '本頁「學習內容、課程與職涯」屬學類通論參考，非該校專屬修課或分組規定；報名前請務必核對下方 116 官方校系分則。'
    },
    needs_review: {
      key: 'needs_review',
      icon: '🟠',
      label: '待核對／示範資料',
      notice: '本筆資料目前標記為「待核對」或「示範佔位樣本」，請勿作為實際填報依據，並務必以官方簡章為準。'
    }
  };

  NS.registerEncyclopediaChunk = function (chunkName, dataMap) {
    if (!chunkName || !dataMap || typeof dataMap !== 'object') return;
    chunkCache[chunkName] = dataMap;
  };

  function getIndex() {
    return NS.ENCYCLOPEDIA_INDEX || { meta: { total: 0 }, entries: {} };
  }

  function getIndexEntry(code) {
    var idx = getIndex();
    return (idx.entries && idx.entries[code]) || null;
  }

  function getTrustMeta(level) {
    return TRUST_META[level] || TRUST_META.needs_review;
  }

  function getTechDemoEntries() {
    var idx = getIndex();
    var out = [];
    Object.keys(idx.entries || {}).sort().forEach(function (code) {
      var item = idx.entries[code];
      if (item && item.channel === 'tech_4yr') {
        out.push(Object.assign({ dept_code: code }, item));
      }
    });
    return out;
  }

  function getChunkCacheVersion() {
    var dataMeta = (NS.SAMPLE_DATA && NS.SAMPLE_DATA.meta) || {};
    var idxMeta = (NS.ENCYCLOPEDIA_INDEX && NS.ENCYCLOPEDIA_INDEX.meta) || {};
    return String(dataMeta.data_version || idxMeta.version || idxMeta.updated_at || '20270101');
  }

  function loadChunk(chunkName) {
    if (chunkCache[chunkName]) {
      return Promise.resolve(chunkCache[chunkName]);
    }
    if (chunkLoading[chunkName]) {
      return chunkLoading[chunkName];
    }

    chunkLoading[chunkName] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var ver = getChunkCacheVersion();
      script.src = BASE_PREFIX + 'data/encyclopedia/chunks/' + encodeURIComponent(chunkName) + '.js?v=' + encodeURIComponent(ver);
      script.async = true;
      script.onload = function () {
        delete chunkLoading[chunkName];
        if (chunkCache[chunkName]) {
          resolve(chunkCache[chunkName]);
        } else {
          reject(new Error('分片載入後未註冊資料：' + chunkName));
        }
      };
      script.onerror = function () {
        delete chunkLoading[chunkName];
        reject(new Error('無法載入百科分片：' + chunkName));
      };
      document.head.appendChild(script);
    });

    return chunkLoading[chunkName];
  }

  /**
   * 載入單一校系百科詳情；若尚未建檔則回傳 null（供前端呈現優雅回退）
   */
  function loadDetail(code) {
    var idxEntry = getIndexEntry(code);
    if (!idxEntry || !idxEntry.chunk) {
      return Promise.resolve(null);
    }
    return loadChunk(idxEntry.chunk).then(function (chunkMap) {
      return chunkMap[code] || null;
    });
  }

  /**
   * 同步讀取快取中的校系百科詳情（供 beforeprint 同步後援使用）
   * 回傳值：物件=已快取；null=確認尚未建檔；undefined=已建檔但分片尚未預載
   */
  function getCachedDetail(code) {
    var idxEntry = getIndexEntry(code);
    if (!idxEntry || !idxEntry.chunk) {
      return null;
    }
    var chunkMap = chunkCache[idxEntry.chunk];
    if (!chunkMap) {
      return undefined;
    }
    return chunkMap[code] || null;
  }

  function buildOfficialCacUrl(code) {
    if (!code || !/^\d{6}$/.test(code)) return '';
    return 'https://www.cac.edu.tw/apply116/system/ColQry_116ApplyxForStudent_F75reOza/html/116_' + code + '.htm?v=1.0';
  }

  NS.Encyclopedia = {
    TRUST_META: TRUST_META,
    getIndex: getIndex,
    getIndexEntry: getIndexEntry,
    getTrustMeta: getTrustMeta,
    getTechDemoEntries: getTechDemoEntries,
    loadDetail: loadDetail,
    getCachedDetail: getCachedDetail,
    buildOfficialCacUrl: buildOfficialCacUrl
  };
})(window);
