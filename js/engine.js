/**
 * 116 學年度大學申請入學 — 核心一階落點預測引擎（純函式、無 DOM 依賴）
 * 掛載命名空間：window.GSAT116.Engine
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});

  var SUBJECT_ORDER = ['國', '英', '數A', '數B', '社', '自'];
  var SUBJECT_ALIAS = {
    '國文': '國', '國語文': '國', '國': '國',
    '英文': '英', '英語文': '英', '英': '英',
    '數學A': '數A', '數學a': '數A', '數a': '數A', '數A': '數A',
    '數學B': '數B', '數學b': '數B', '數b': '數B', '數B': '數B',
    '社會': '社', '社': '社',
    '自然': '自', '自': '自'
  };
  var DEPT_REQ_FIELDS = [
    { subject: '國', field: 'req_ch' },
    { subject: '英', field: 'req_en' },
    { subject: '數A', field: 'req_ma' },
    { subject: '數B', field: 'req_mb' },
    { subject: '社', field: 'req_so' },
    { subject: '自', field: 'req_sc' }
  ];
  var EL_RANK = { A: 4, B: 3, C: 2, F: 1, '': 0 };
  var STD_KEY_MAP = { '頂': 'top', '前': 'front', '均': 'avg', '後': 'back', '底': 'bottom' };

  var TIER_META = {
    dream: { key: 'dream', label: '夢幻衝刺', short: '夢幻', icon: '🟠', order: 1 },
    changed: { key: 'changed', label: '制度異動／謹慎參考', short: '異動', icon: '⚠️', order: 2 },
    stable: { key: 'stable', label: '穩健落點', short: '穩健', icon: '🔵', order: 3 },
    safe: { key: 'safe', label: '安全保底', short: '保底', icon: '🟢', order: 4 },
    high_risk: { key: 'high_risk', label: '極高風險', short: '高風險', icon: '⚫', order: 5 },
    unqualified: { key: 'unqualified', label: '未過檢定', short: '未過', icon: '⛔', order: 6 }
  };

  function parseSubjects(expr) {
    if (!expr) return [];
    var parts = String(expr)
      .split(/[+＋、,/／\s]+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    var result = [];
    for (var i = 0; i < parts.length; i++) {
      var mapped = SUBJECT_ALIAS[parts[i]] || parts[i];
      if (result.indexOf(mapped) === -1) result.push(mapped);
    }
    var allKnown = result.every(function (s) { return SUBJECT_ORDER.indexOf(s) !== -1; });
    if (allKnown) {
      result.sort(function (a, b) {
        return SUBJECT_ORDER.indexOf(a) - SUBJECT_ORDER.indexOf(b);
      });
    }
    return result;
  }

  function normalizeExpr(expr) {
    return parseSubjects(expr).join('+');
  }

  function toNumberOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  /**
   * 取得某一級分（支援小數內插）的累計百分比 cum_pct（tableDesc 須為分數降冪排列）
   */
  function getCumPercentile(tableDesc, score) {
    if (!tableDesc || tableDesc.length === 0 || score === null || !isFinite(Number(score))) {
      return null;
    }
    var target = Number(score);
    var first = tableDesc[0];
    var last = tableDesc[tableDesc.length - 1];
    if (target >= first.score) return first.cum_pct;
    if (target <= last.score) return last.cum_pct;

    for (var i = 0; i < tableDesc.length - 1; i++) {
      var hi = tableDesc[i];
      var lo = tableDesc[i + 1];
      if (target === hi.score) return hi.cum_pct;
      if (target === lo.score) return lo.cum_pct;
      if (target < hi.score && target > lo.score) {
        var span = hi.score - lo.score;
        if (span <= 0) return hi.cum_pct;
        var t = (hi.score - target) / span;
        return hi.cum_pct + t * (lo.cum_pct - hi.cum_pct);
      }
    }
    return last.cum_pct;
  }

  /**
   * 估算單一篩選關卡的門檻稀缺度（累計百分比，越小代表越難）
   * - 優先查官方單科或官方組合累計表
   * - 無組合表時，以各單科在平均級分的累計百分比搭配科數修正估算
   */
  function getStageCutoffPercentile(subjExpr, cutoff, yearTables) {
    if (!yearTables) return null;
    var subjs = parseSubjects(subjExpr);
    if (subjs.length === 0) return null;
    var canon = subjs.join('+');

    if (yearTables[canon]) {
      var directPct = getCumPercentile(yearTables[canon], cutoff);
      if (directPct !== null && isFinite(directPct)) {
        return { pct: Math.max(0.01, directPct), method: 'table' };
      }
    }

    var avgScore = cutoff / subjs.length;
    var singlePcts = [];
    for (var i = 0; i < subjs.length; i++) {
      var tbl = yearTables[subjs[i]];
      if (tbl) {
        var sp = getCumPercentile(tbl, avgScore);
        if (sp !== null && isFinite(sp)) singlePcts.push(sp);
      }
    }
    if (singlePcts.length === 0) return null;
    var meanPct = singlePcts.reduce(function (acc, v) { return acc + v; }, 0) / singlePcts.length;
    // 多科同時高分的稀缺度高於單科同均分，以 √^0.55 平滑下修累計百分比（n=1 時維持原值）
    var estPct = meanPct / Math.pow(subjs.length, 0.55);
    return { pct: Math.max(0.01, Math.min(100, estPct)), method: 'est' };
  }

  /**
   * 計算客觀「入學門檻指標」：
   * 1. 代表關卡顯示（thresholdSubjCount / thresholdCutoff / avgThreshold）：
   *    優先取最新可得歷年（115 優先，回退 114/113）中「採計科目數最多」的關卡；
   *    同科數多關時，優先取倍率較小之決戰關，再比門檻總級分較高者。
   * 2. 排序權重（difficultyScore）：
   *    以「門檻稀缺度（所有篩選關卡中最嚴格／最低累計百分比）」為主排序（100 - minPct），
   *    對歷年曾觸發超額篩選者給予合理微加權（+0.05），並以代表關卡科數（×0.001）作平手細分；
   *    若無累計表可用則優雅回退至 avgThreshold + subjCount * 0.001。
   */
  function computeDifficultyMetrics(historyByYear, historyYears, percentilesByYear) {
    var yearsDesc = (historyYears || [115, 114, 113]).slice().sort(function (a, b) {
      return Number(b) - Number(a);
    });

    for (var yi = 0; yi < yearsDesc.length; yi++) {
      var hy = yearsDesc[yi];
      var stages = historyByYear[hy] || [];
      var yearTables = percentilesByYear ? percentilesByYear[hy] : null;
      var best = null;
      var minPct = null;
      var minPctMethod = null;
      var anyTie = false;
      var stageChainParts = [];

      for (var i = 0; i < stages.length; i++) {
        var st = stages[i];
        if (!st || st.cutoff_score === null || st.cutoff_score === undefined || st.cutoff_score === '') continue;
        var cutoff = Number(st.cutoff_score);
        if (!isFinite(cutoff) || cutoff <= 0) continue;

        var subjs = parseSubjects(st.subj_expr);
        if (subjs.length > 0) {
          stageChainParts.push(subjs.join('+') + ' ' + cutoff);
        }
        var isAllGsat = subjs.length > 0 && subjs.every(function (s) {
          return SUBJECT_ORDER.indexOf(s) !== -1;
        });
        if (!isAllGsat) continue;

        if (st.tie_triggered === 'Y') anyTie = true;

        var subjCount = subjs.length;
        var ratio = toNumberOrNull(st.ratio);
        var ratioRank = ratio !== null ? ratio : 999;
        var avg1 = Math.round((cutoff / subjCount) * 10) / 10;

        if (
          !best ||
          subjCount > best.thresholdSubjCount ||
          (subjCount === best.thresholdSubjCount && ratioRank < best.ratioRank) ||
          (subjCount === best.thresholdSubjCount && ratioRank === best.ratioRank && cutoff > best.thresholdCutoff)
        ) {
          best = {
            thresholdYear: hy,
            avgThreshold: avg1,
            thresholdSubjCount: subjCount,
            thresholdExpr: subjs.join('+'),
            thresholdCutoff: cutoff,
            ratioRank: ratioRank
          };
        }

        var pctInfo = getStageCutoffPercentile(st.subj_expr, cutoff, yearTables);
        if (pctInfo && (minPct === null || pctInfo.pct < minPct)) {
          minPct = pctInfo.pct;
          minPctMethod = pctInfo.method;
        }
      }

      if (best) {
        var tieBonus = anyTie ? 0.05 : 0;
        var diffScore = minPct !== null
          ? round3((100 - minPct) + tieBonus + best.thresholdSubjCount * 0.001)
          : round3(best.avgThreshold + tieBonus + best.thresholdSubjCount * 0.001);

        var thresholdChain = stageChainParts.join(' → ');
        return {
          thresholdYear: best.thresholdYear,
          avgThreshold: best.avgThreshold,
          thresholdSubjCount: best.thresholdSubjCount,
          thresholdExpr: best.thresholdExpr,
          thresholdCutoff: best.thresholdCutoff,
          thresholdChain: thresholdChain,
          thresholdSummary: thresholdChain ? (best.thresholdYear + ' 篩選：' + thresholdChain) : '',
          minCutoffPct: minPct !== null ? round2(minPct) : null,
          minCutoffPctMethod: minPctMethod,
          difficultyScore: diffScore
        };
      }
    }

    return {
      thresholdYear: null,
      avgThreshold: null,
      thresholdSubjCount: 0,
      thresholdExpr: '',
      thresholdCutoff: null,
      thresholdChain: '',
      thresholdSummary: '',
      minCutoffPct: null,
      minCutoffPctMethod: null,
      difficultyScore: null
    };
  }

  function compareByDifficultyDesc(a, b) {
    var da = a && a.difficultyScore !== null && a.difficultyScore !== undefined ? a.difficultyScore : null;
    var db = b && b.difficultyScore !== null && b.difficultyScore !== undefined ? b.difficultyScore : null;
    if (da === null && db === null) return 0;
    if (da === null) return 1;
    if (db === null) return -1;
    if (Math.abs(db - da) > 0.00001) return db - da;
    var ca = a.thresholdSubjCount || 0;
    var cb = b.thresholdSubjCount || 0;
    if (cb !== ca) return cb - ca;
    var ma = a.finalMargin === null || a.finalMargin === undefined ? -999 : a.finalMargin;
    var mb = b.finalMargin === null || b.finalMargin === undefined ? -999 : b.finalMargin;
    return mb - ma;
  }

  var NO_ONSITE_KEYWORDS = ['沒有舉辦', '自由參加', '免面試', '僅書審'];

  /**
   * 統一判定是否為「明確載明免到場／自由參加」之校系。
   * 嚴格區分：日期空白、缺值或未公告不得被歸類為免到場。
   */
  function isNoOnSiteExam(dept) {
    if (!dept) return false;
    var note = String(dept.exam_date_note || '').trim();
    if (!note) return false;
    for (var i = 0; i < NO_ONSITE_KEYWORDS.length; i++) {
      if (note.indexOf(NO_ONSITE_KEYWORDS[i]) !== -1) return true;
    }
    return false;
  }

  function getExamStartSortKey(dept) {
    if (isNoOnSiteExam(dept)) {
      return Number.POSITIVE_INFINITY;
    }
    var start = String((dept && dept.exam_date_start) || '').trim();
    if (!start) {
      return Number.POSITIVE_INFINITY;
    }
    var parts = start.replace(/\//g, '-').split('-');
    if (parts.length !== 3) return Number.POSITIVE_INFINITY;
    var ms = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
  }

  /**
   * 依使用者選擇排序模式排列評估結果
   * sortBy: 'smart'（預設）| 'difficulty' | 'margin' | 'exam_date'
   */
  function sortResults(results, sortBy) {
    var mode = sortBy || 'smart';
    var orderMap = { dream: 1, stable: 2, safe: 3, changed: 4, high_risk: 5, unqualified: 6 };
    return (results || []).slice().sort(function (a, b) {
      if (mode === 'difficulty') {
        var dDiff = compareByDifficultyDesc(a, b);
        if (dDiff !== 0) return dDiff;
        return String(a.deptCode || '').localeCompare(String(b.deptCode || ''));
      }
      if (mode === 'margin') {
        var ma = a.finalMargin === null || a.finalMargin === undefined ? -999 : a.finalMargin;
        var mb = b.finalMargin === null || b.finalMargin === undefined ? -999 : b.finalMargin;
        if (mb !== ma) return mb - ma;
        return compareByDifficultyDesc(a, b);
      }
      if (mode === 'exam_date') {
        var ka = getExamStartSortKey(a.dept);
        var kb = getExamStartSortKey(b.dept);
        if (ka !== kb) return ka - kb;
        return compareByDifficultyDesc(a, b);
      }
      // 預設 'smart'：同落點區間內依 difficultyScore 由高到低（不浪費分數）
      var oa = orderMap[a.tier] || 9;
      var ob = orderMap[b.tier] || 9;
      if (oa !== ob) return oa - ob;
      var sDiff = compareByDifficultyDesc(a, b);
      if (sDiff !== 0) return sDiff;
      return String(a.deptCode || '').localeCompare(String(b.deptCode || ''));
    });
  }

  function parseConfig(settings) {
    var s = settings || {};
    var targetYear = Number(s.target_year) || 116;
    var historyYears = String(s.history_years || '115,114,113')
      .split(',')
      .map(function (x) { return Number(x.trim()); })
      .filter(function (x) { return isFinite(x) && x > 0; });

    var weights = {};
    String(s.year_weights || '115:0.5,114:0.3,113:0.2')
      .split(',')
      .forEach(function (pair) {
        var kv = pair.split(':');
        if (kv.length === 2) {
          var y = Number(kv[0].trim());
          var w = Number(kv[1].trim());
          if (isFinite(y) && isFinite(w) && w > 0) weights[y] = w;
        }
      });

    return {
      targetYear: targetYear,
      historyYears: historyYears,
      yearWeights: weights,
      safeMin: toNumberOrNull(s.safe_min) !== null ? Number(s.safe_min) : 1.0,
      stableMin: toNumberOrNull(s.stable_min) !== null ? Number(s.stable_min) : -0.5,
      dreamMin: toNumberOrNull(s.dream_min) !== null ? Number(s.dream_min) : -2.0,
      tieNearThreshold: toNumberOrNull(s.tie_near_threshold) !== null ? Number(s.tie_near_threshold) : 0.5,
      tiePenalty: toNumberOrNull(s.tie_penalty) !== null ? Number(s.tie_penalty) : 0.5,
      quotaWarnPct: toNumberOrNull(s.quota_warn_pct) !== null ? Number(s.quota_warn_pct) : 20
    };
  }

  /**
   * 建置索引以加速全台 2,000+ 校系批次試算
   */
  function buildDatasetIndex(dataset) {
    var config = parseConfig(dataset.settings);

    // 五標索引：standards[year][subject] = { top, front, avg, back, bottom }
    var standards = {};
    (dataset.benchmarks || []).forEach(function (b) {
      var y = Number(b.year);
      if (!standards[y]) standards[y] = {};
      standards[y][SUBJECT_ALIAS[b.subject] || b.subject] = b;
    });

    // 累計百分比表索引：percentiles[year][canonicalKey] = [ { score, cum_pct, mid_pct }, ... ]（score 降冪）
    var percentiles = {};
    (dataset.percentiles || []).forEach(function (p) {
      var y = Number(p.year);
      var key = normalizeExpr(p.subject_key);
      if (!percentiles[y]) percentiles[y] = {};
      if (!percentiles[y][key]) percentiles[y][key] = [];
      percentiles[y][key].push({
        score: Number(p.score),
        cum_pct: Number(p.cum_pct),
        count: toNumberOrNull(p.count),
        cum_count: toNumberOrNull(p.cum_count)
      });
    });

    Object.keys(percentiles).forEach(function (yKey) {
      Object.keys(percentiles[yKey]).forEach(function (sKey) {
        var arr = percentiles[yKey][sKey].sort(function (a, b) { return b.score - a.score; });
        for (var i = 0; i < arr.length; i++) {
          var upper = i === 0 ? 0 : arr[i - 1].cum_pct;
          var lower = arr[i].cum_pct;
          arr[i].upper_pct = upper;
          arr[i].mid_pct = (upper + lower) / 2;
        }
      });
    });

    // 歷年篩選標準索引：historyByCode[deptCode][year] = [ ...依 ratio 降冪 ]
    var historyByCode = {};
    (dataset.history || []).forEach(function (h) {
      var code = String(h.dept_code || '').trim();
      var y = Number(h.year);
      if (!code || !isFinite(y)) return;
      if (!historyByCode[code]) historyByCode[code] = {};
      if (!historyByCode[code][y]) historyByCode[code][y] = [];
      historyByCode[code][y].push({
        year: y,
        dept_code: code,
        stage_order: toNumberOrNull(h.stage_order) || 99,
        ratio: toNumberOrNull(h.ratio) || 0,
        subj_expr: normalizeExpr(h.subj_expr),
        cutoff_score: Number(h.cutoff_score),
        tie_triggered: String(h.tie_triggered || 'N').toUpperCase() === 'Y' ? 'Y' : 'N',
        tie_subj_expr: normalizeExpr(h.tie_subj_expr),
        tie_cutoff_score: toNumberOrNull(h.tie_cutoff_score),
        notes: String(h.notes || '')
      });
    });
    Object.keys(historyByCode).forEach(function (code) {
      Object.keys(historyByCode[code]).forEach(function (y) {
        historyByCode[code][y].sort(function (a, b) {
          if (b.ratio !== a.ratio) return b.ratio - a.ratio;
          return a.stage_order - b.stage_order;
        });
      });
    });

    // 校系變更更碼索引：mappingByNewCode[newCode116] = [ ... ]
    var mappingByNewCode = {};
    (dataset.dept_mapping || []).forEach(function (m) {
      var newCode = String(m.new_dept_code_116 || '').trim();
      if (!newCode) return;
      if (!mappingByNewCode[newCode]) mappingByNewCode[newCode] = [];
      mappingByNewCode[newCode].push(m);
    });

    return {
      config: config,
      standards: standards,
      percentiles: percentiles,
      historyByCode: historyByCode,
      mappingByNewCode: mappingByNewCode
    };
  }

  /**
   * 取得某一級分的區間中位累計百分比 p_mid（tableDesc 須為分數降冪排列）
   */
  function getMidPercentile(tableDesc, score) {
    if (!tableDesc || tableDesc.length === 0) return null;
    var target = Number(score);
    for (var i = 0; i < tableDesc.length; i++) {
      if (tableDesc[i].score === target) {
        return tableDesc[i].mid_pct;
      }
    }
    // 找不到完全相符整數級分時，以最接近邊界處理
    if (target > tableDesc[0].score) return tableDesc[0].mid_pct;
    return tableDesc[tableDesc.length - 1].mid_pct;
  }

  /**
   * 以各級分 mid_pct 為錨點，由累計百分比連續線性內插反查等效級分
   */
  function invertPercentileToScore(tableDesc, targetPct) {
    if (!tableDesc || tableDesc.length === 0 || targetPct === null || !isFinite(targetPct)) {
      return null;
    }
    // tableDesc[0] 分數最高、mid_pct 最小；尾端分數最低、mid_pct 最大
    var first = tableDesc[0];
    var last = tableDesc[tableDesc.length - 1];
    if (targetPct <= first.mid_pct) return first.score;
    if (targetPct >= last.mid_pct) return last.score;

    for (var i = 0; i < tableDesc.length - 1; i++) {
      var hi = tableDesc[i];     // 高分、低累計%
      var lo = tableDesc[i + 1]; // 低分、高累計%
      if (targetPct >= hi.mid_pct && targetPct <= lo.mid_pct) {
        var span = lo.mid_pct - hi.mid_pct;
        if (span <= 0) return hi.score;
        var ratio = (targetPct - hi.mid_pct) / span;
        return hi.score - ratio * (hi.score - lo.score);
      }
    }
    return last.score;
  }

  /**
   * 將使用者 116 級分依累計人數百分比平移換算至指定歷年年度
   * 優先使用官方組合表（如 國+英+數A+自），不存在時退回各單科等效級分加總
   */
  function translateScore(userScores, expr, targetYear, historyYear, percentilesByYear) {
    var subjects = parseSubjects(expr);
    var canonical = subjects.join('+');
    if (subjects.length === 0) {
      return { valid: false, reason: '無效科目組合', subjects: [], canonicalExpr: '' };
    }

    var missing = subjects.filter(function (s) {
      return userScores[s] === null || userScores[s] === undefined || userScores[s] === '';
    });
    if (missing.length > 0) {
      return {
        valid: false,
        reason: '未填寫報考科目：' + missing.join('、'),
        missingSubjects: missing,
        subjects: subjects,
        canonicalExpr: canonical
      };
    }

    var rawSum = subjects.reduce(function (acc, s) { return acc + Number(userScores[s]); }, 0);
    var targetTables = (percentilesByYear && percentilesByYear[targetYear]) || {};
    var histTables = (percentilesByYear && percentilesByYear[historyYear]) || {};

    // 1) 官方單科或官方多科組合累計表優先直接查表
    if (targetTables[canonical] && histTables[canonical]) {
      var midPct = getMidPercentile(targetTables[canonical], rawSum);
      var eqScore = invertPercentileToScore(histTables[canonical], midPct);
      if (eqScore !== null) {
        return {
          valid: true,
          method: subjects.length === 1 ? 'single_table' : 'combo_table',
          subjects: subjects,
          canonicalExpr: canonical,
          rawScore: rawSum,
          midPct: round2(midPct),
          equivalentScore: round2(eqScore),
          parts: null
        };
      }
    }

    // 2) 退回單科累計百分比換算後加總
    var parts = [];
    var eqSum = 0;
    for (var i = 0; i < subjects.length; i++) {
      var s = subjects[i];
      var sScore = Number(userScores[s]);
      if (targetTables[s] && histTables[s]) {
        var sPct = getMidPercentile(targetTables[s], sScore);
        var sEq = invertPercentileToScore(histTables[s], sPct);
        eqSum += sEq;
        parts.push({
          subject: s,
          rawScore: sScore,
          midPct: round2(sPct),
          equivalentScore: round2(sEq)
        });
      } else {
        // 若缺乏累計表則原分比較並註記
        eqSum += sScore;
        parts.push({
          subject: s,
          rawScore: sScore,
          midPct: null,
          equivalentScore: sScore
        });
      }
    }

    return {
      valid: true,
      method: 'single_sum_est',
      subjects: subjects,
      canonicalExpr: canonical,
      rawScore: rawSum,
      midPct: null,
      equivalentScore: round2(eqSum),
      parts: parts
    };
  }

  /**
   * 取得 116 校系倍率關卡（強制依倍率由大到小排序）
   */
  function getDeptStages116(dept) {
    var stages = [];
    for (var i = 1; i <= 5; i++) {
      var subj = normalizeExpr(dept['m' + i + '_subj']);
      var ratio = toNumberOrNull(dept['m' + i + '_ratio']);
      if (subj && ratio !== null && ratio > 0) {
        stages.push({
          rawOrder: i,
          subj_expr: subj,
          subjects: parseSubjects(subj),
          ratio: ratio
        });
      }
    }
    stages.sort(function (a, b) {
      if (b.ratio !== a.ratio) return b.ratio - a.ratio;
      return a.rawOrder - b.rawOrder;
    });
    return stages;
  }

  /**
   * 第一關：檢核 116 五標與英聽等級
   * 依甄選會簡章規定：同一校系同時設定「數A」與「數B」檢定標準時，考生只需其中一科達標即可。
   */
  function checkRequirements(userScores, userEl, dept, standards116) {
    var checks = [];
    var failures = [];
    var stdMap = standards116 || {};

    var reqMa = String(dept.req_ma || '').trim();
    var reqMb = String(dept.req_mb || '').trim();
    var eitherMath = !!(reqMa && reqMb);

    DEPT_REQ_FIELDS.forEach(function (item) {
      if (eitherMath && (item.subject === '數A' || item.subject === '數B')) {
        return; // 改由下方合併為「數A/數B 擇一」檢核
      }
      var reqLabel = String(dept[item.field] || '').trim();
      if (!reqLabel) return;
      var stdKey = STD_KEY_MAP[reqLabel];
      var requiredScore = (stdMap[item.subject] && stdKey) ? Number(stdMap[item.subject][stdKey]) : null;
      var userScore = toNumberOrNull(userScores[item.subject]);

      var passed = false;
      var diff = null;
      if (userScore === null) {
        passed = false;
      } else if (requiredScore !== null) {
        diff = userScore - requiredScore;
        passed = diff >= 0;
      } else {
        passed = true;
      }

      var check = {
        subject: item.subject,
        reqLabel: reqLabel + '標',
        requiredScore: requiredScore,
        userScore: userScore,
        diff: diff,
        passed: passed
      };
      checks.push(check);
      if (!passed) {
        failures.push(
          userScore === null
            ? item.subject + '未報考（需' + reqLabel + '標 ' + requiredScore + ' 級分）'
            : item.subject + '差 ' + Math.abs(diff) + ' 級分（需' + reqLabel + '標 ' + requiredScore + '）'
        );
      }
    });

    if (eitherMath) {
      var keyA = STD_KEY_MAP[reqMa];
      var keyB = STD_KEY_MAP[reqMb];
      var needA = (stdMap['數A'] && keyA) ? Number(stdMap['數A'][keyA]) : null;
      var needB = (stdMap['數B'] && keyB) ? Number(stdMap['數B'][keyB]) : null;
      var uA = toNumberOrNull(userScores['數A']);
      var uB = toNumberOrNull(userScores['數B']);
      var passA = uA !== null && needA !== null && uA >= needA;
      var passB = uB !== null && needB !== null && uB >= needB;
      var passedMath = passA || passB;
      var userMathText = 'A:' + (uA === null ? '未考' : uA) + ' / B:' + (uB === null ? '未考' : uB);
      var reqMathText = reqMa + '標' + (needA !== null ? needA : '') + ' 或 ' + reqMb + '標' + (needB !== null ? needB : '');
      checks.push({
        subject: '數A/數B(擇一)',
        reqLabel: reqMathText,
        requiredScore: '',
        userScore: userMathText,
        diff: null,
        passed: passedMath
      });
      if (!passedMath) {
        failures.push('數A/數B 擇一未達標（需 ' + reqMathText + '，目前 ' + userMathText + '）');
      }
    }

    var reqEl = String(dept.req_el || '').trim().toUpperCase();
    if (reqEl) {
      var uEl = String(userEl || '').trim().toUpperCase();
      var passedEl = (EL_RANK[uEl] || 0) >= (EL_RANK[reqEl] || 0);
      checks.push({
        subject: '英聽',
        reqLabel: reqEl + '級',
        requiredScore: reqEl,
        userScore: uEl || '未考',
        diff: null,
        passed: passedEl
      });
      if (!passedEl) {
        failures.push('英聽未達 ' + reqEl + ' 級（目前：' + (uEl || '未考') + '）');
      }
    }

    return {
      passed: failures.length === 0,
      checks: checks,
      failures: failures
    };
  }

  /**
   * 取得校系歷年篩選資料（透過 05_校系變更對照表 自動銜接更碼前代碼）
   */
  function resolveHistoryForDept(deptCode, index) {
    var direct = index.historyByCode[deptCode];
    var mappedFrom = null;
    if (!direct && index.mappingByNewCode[deptCode]) {
      var maps = index.mappingByNewCode[deptCode];
      for (var i = 0; i < maps.length; i++) {
        var oldCode = String(maps[i].old_dept_code || '').trim();
        if (oldCode && index.historyByCode[oldCode]) {
          direct = index.historyByCode[oldCode];
          mappedFrom = maps[i];
          break;
        }
      }
    }
    return {
      historyByYear: direct || {},
      mappedFrom: mappedFrom
    };
  }

  /**
   * 合併同倍率關卡並依「國→英→數A→數B→社→自」正規化去重（純函式）
   * - 僅用於 116 vs 歷年結構比對，不更動 stages116 原陣列以維持雙層視覺卡與「最終決戰關」顯示。
   * - 相容已合併欄位（如 國+英）與同倍率單科（如 社）再合併、去重。
   */
  function mergeSameRatioStages(stages) {
    if (!Array.isArray(stages) || stages.length === 0) return [];
    var bucketMap = {};
    var buckets = [];

    stages.forEach(function (st, idx) {
      var ratio = toNumberOrNull(st && st.ratio);
      if (ratio === null || ratio <= 0) return;
      var expr = String((st && st.subj_expr) || '').trim();
      if (!expr) return;

      var key = String(round3(ratio));
      if (!bucketMap[key]) {
        bucketMap[key] = {
          ratio: ratio,
          rawOrder: (st && st.rawOrder !== undefined) ? st.rawOrder : idx,
          subjects: []
        };
        buckets.push(bucketMap[key]);
      }

      var toks = parseSubjects(expr);
      toks.forEach(function (t) {
        if (bucketMap[key].subjects.indexOf(t) === -1) {
          bucketMap[key].subjects.push(t);
        }
      });
    });

    buckets.sort(function (a, b) {
      if (b.ratio !== a.ratio) return b.ratio - a.ratio;
      return a.rawOrder - b.rawOrder;
    });

    return buckets.map(function (b) {
      var allKnown = b.subjects.every(function (s) { return SUBJECT_ORDER.indexOf(s) !== -1; });
      if (allKnown) {
        b.subjects.sort(function (x, y) {
          return SUBJECT_ORDER.indexOf(x) - SUBJECT_ORDER.indexOf(y);
        });
      }
      return {
        ratio: b.ratio,
        subjects: b.subjects,
        subj_expr: b.subjects.join('+')
      };
    });
  }

  /**
   * 偵測 116 學年度 vs 115（或最近有資料年度）的制度異動
   * severity: 'blocking'（不可直接套舊分判保底）| 'caution'（保留分級但加掛方向警示）| 'none'
   * direction: 'none' | 'favorable'（利多變寬）| 'strict'（風險變嚴）| 'mixed'（增減互見）| 'neutral'（待核對）| 'structural'（改科目／無歷年）
   */
  var DIRECTION_META = {
    favorable: { key: 'favorable', label: '利多變寬', icon: '↗' },
    strict: { key: 'strict', label: '風險變嚴', icon: '↘' },
    mixed: { key: 'mixed', label: '增減互見', icon: '⇄' },
    neutral: { key: 'neutral', label: '須核對簡章', icon: '△' },
    structural: { key: 'structural', label: '改科目／無歷年', icon: '◇' }
  };

  function detectNoteDirection(noteText) {
    var t = String(noteText || '').trim();
    if (!t) return null;
    var fav = /放寬|調降|下調|刪除檢定|取消檢定|降低/.test(t);
    var str = /變嚴|調升|上調|提高|新增.*檢定|加嚴/.test(t);
    if (fav && str) return 'mixed';
    if (fav) return 'favorable';
    if (str) return 'strict';
    return null;
  }

  function detectChanges(dept, stages116, historyByYear, mappedFrom, config) {
    var reasons = [];
    var severity = 'none';
    var hasFavorable = false;
    var hasStrict = false;
    var stageOrderSwapped = false;
    var manualFlag = String(dept.change_flag || 'AUTO').toUpperCase();
    var manualNote = String(dept.change_note || '').trim();

    function upgradeSeverity(level) {
      var rank = { none: 0, caution: 1, blocking: 2 };
      if (rank[level] > rank[severity]) severity = level;
    }

    if (mappedFrom) {
      reasons.push('更碼銜接：已自動對應舊代碼 ' + mappedFrom.old_dept_code + ' 歷年標準');
      upgradeSeverity('caution');
    }

    // 找出最近一個有歷史紀錄的年度（優先 115）
    var refYear = null;
    for (var i = 0; i < config.historyYears.length; i++) {
      var y = config.historyYears[i];
      if (historyByYear[y] && historyByYear[y].length > 0) {
        refYear = y;
        break;
      }
    }

    if (refYear === null) {
      reasons.push('無歷年篩選標準（可能為 116 新設或改組校系）');
      upgradeSeverity('blocking');
    } else {
      var refStages = historyByYear[refYear];
      // 僅將 116 同倍率科目自動合併並正規化後與歷年關卡比對；
      // 歷年端保留原始關卡列數（避免誤併極少數同外倍率分項列舉的醫學／牙醫／土木校系）。
      var merged116 = mergeSameRatioStages(stages116);
      var normRef = refStages.map(function (st) {
        return {
          ratio: st.ratio,
          subj_expr: normalizeExpr(st.subj_expr)
        };
      });

      var sig116 = merged116.map(function (s) { return s.subj_expr; });
      var sigRef = normRef.map(function (s) { return s.subj_expr; });

      var exactSeqMatch = sig116.length === sigRef.length &&
        sig116.every(function (expr, idx) { return expr === sigRef[idx]; });

      if (exactSeqMatch) {
        // 合併正規化後科目序列完全一致，逐關比對倍率是否異動
        for (var k = 0; k < merged116.length; k++) {
          var r116 = merged116[k].ratio;
          var rRef = normRef[k].ratio;
          if (Math.abs(r116 - rRef) >= 0.5) {
            var expanded = r116 > rRef;
            if (expanded) hasFavorable = true;
            else hasStrict = true;
            var dirHint = expanded ? '倍率放大，通過機會可能增加' : '倍率縮小，門檻可能提高';
            reasons.push('「' + merged116[k].subj_expr + '」倍率由 ' + rRef + ' 改為 ' + r116 + '（' + dirHint + '）');
            upgradeSeverity('caution');
          }
        }
      } else {
        // 檢查是否為純「關卡順序對調／倍率對調」（科目集合完全相同但順序不同）
        var set116 = sig116.slice().sort().join('|');
        var setRef = sigRef.slice().sort().join('|');
        if (sig116.length === sigRef.length && set116 === setRef) {
          stageOrderSwapped = true;
          var final116 = merged116[merged116.length - 1];
          var finalRef = normRef[normRef.length - 1];
          var finalFlipped = final116.subj_expr !== finalRef.subj_expr;

          if (finalFlipped) {
            reasons.push(
              '決戰科翻轉（' + refYear + '：' + sigRef.join(' → ') + ' ｜ 116：' + sig116.join(' → ') +
              '；末關由「' + finalRef.subj_expr + '」改為「' + final116.subj_expr + '」）'
            );
            upgradeSeverity('blocking');
          } else {
            // 末關決戰科相同，僅前段關卡順序對調：保留 caution 警示並標示倍率變化
            reasons.push(
              '前段關卡順序對調（' + refYear + '：' + sigRef.join(' → ') + ' ｜ 116：' + sig116.join(' → ') +
              '；末關仍為「' + final116.subj_expr + '」）'
            );
            upgradeSeverity('caution');
            var refByExpr = {};
            normRef.forEach(function (rs) { refByExpr[rs.subj_expr] = rs.ratio; });
            merged116.forEach(function (ms) {
              var oldR = refByExpr[ms.subj_expr];
              if (oldR !== undefined && Math.abs(ms.ratio - oldR) >= 0.5) {
                if (ms.ratio > oldR) hasFavorable = true;
                else hasStrict = true;
                reasons.push(
                  '「' + ms.subj_expr + '」倍率由 ' + oldR + ' 改為 ' + ms.ratio +
                  '（' + (ms.ratio > oldR ? '倍率放大，通過機會可能增加' : '倍率縮小，門檻可能提高') + '）'
                );
              }
            });
          }
        } else {
          reasons.push('篩選科目異動（' + refYear + '：' + sigRef.join(' → ') + ' ｜ 116：' + sig116.join(' → ') + '）');
          upgradeSeverity('blocking');
        }
      }
    }

    // 比對招生名額增減
    var q116 = toNumberOrNull(dept.quota_116);
    var q115 = toNumberOrNull(dept.quota_115);
    var quotaDiffPct = null;
    if (q116 !== null && q115 !== null && q115 > 0) {
      quotaDiffPct = round2(((q116 - q115) / q115) * 100);
      if (Math.abs(quotaDiffPct) >= config.quotaWarnPct) {
        if (quotaDiffPct > 0) hasFavorable = true;
        else hasStrict = true;
        var qDir = quotaDiffPct < 0 ? '門檻可能上修' : '通過機會可能略增';
        reasons.push('名額由 ' + q115 + ' → ' + q116 + ' 人（' + (quotaDiffPct > 0 ? '+' : '') + quotaDiffPct + '%，' + qDir + '）');
        upgradeSeverity('caution');
      }
    }

    // 整合人工 change_flag / change_note（僅依明確文字標記方向，絕不憑空推測）
    var noteDir = detectNoteDirection(manualNote);
    if (noteDir === 'favorable' || noteDir === 'mixed') hasFavorable = true;
    if (noteDir === 'strict' || noteDir === 'mixed') hasStrict = true;

    if (manualFlag === 'Y') {
      if (manualNote && reasons.indexOf(manualNote) === -1) reasons.push(manualNote);
      upgradeSeverity(severity === 'blocking' ? 'blocking' : 'caution');
    } else if (manualFlag === 'N') {
      severity = 'none';
      reasons = [];
      hasFavorable = false;
      hasStrict = false;
      stageOrderSwapped = false;
    } else if (manualNote && reasons.length === 0) {
      reasons.push(manualNote);
      upgradeSeverity('caution');
    }

    var isStructural = severity === 'blocking';
    var direction = 'none';
    if (severity === 'none') {
      direction = 'none';
    } else if (isStructural) {
      direction = 'structural';
    } else if (hasFavorable && hasStrict) {
      direction = 'mixed';
    } else if (hasFavorable) {
      direction = 'favorable';
    } else if (hasStrict) {
      direction = 'strict';
    } else {
      direction = 'neutral';
    }

    return {
      severity: severity,
      isChanged: severity !== 'none',
      isBlocking: isStructural,
      isStructural: isStructural,
      hasFavorable: hasFavorable,
      hasStrict: hasStrict,
      stageOrderSwapped: stageOrderSwapped,
      direction: direction,
      directionLabel: direction !== 'none' && DIRECTION_META[direction] ? DIRECTION_META[direction].label : '',
      refYear: refYear,
      quotaDiffPct: quotaDiffPct,
      reasons: reasons,
      manualNote: manualNote
    };
  }

  /**
   * 評估單一校系
   */
  function evaluateDepartment(userInput, dept, index) {
    var config = index.config;
    var userScores = (userInput && userInput.scores) || {};
    var userEl = (userInput && userInput.englishListening) || '';
    var stages116 = getDeptStages116(dept);
    var reqResult = checkRequirements(userScores, userEl, dept, index.standards[config.targetYear]);
    var resolved = resolveHistoryForDept(dept.dept_code, index);
    var historyByYear = resolved.historyByYear;
    var changeInfo = detectChanges(dept, stages116, historyByYear, resolved.mappedFrom, config);

    var yearDetails = [];
    var weightedMarginSum = 0;
    var activeWeightSum = 0;
    var anyTieRisk = false;
    var anyTieTriggered = false;
    var missingExamSubjects = [];

    config.historyYears.forEach(function (hy) {
      var histStages = historyByYear[hy];
      if (!histStages || histStages.length === 0) return;

      var stageResults = [];
      var bottleneck = null;
      var yearValid = true;
      var yearTiePenalty = 0;
      var tieDetail = null;

      for (var i = 0; i < histStages.length; i++) {
        var st = histStages[i];
        var stageSubjs = parseSubjects(st.subj_expr);
        var isAllGsat = stageSubjs.length > 0 && stageSubjs.every(function (s) {
          return SUBJECT_ORDER.indexOf(s) !== -1;
        });
        if (!isAllGsat) {
          stageResults.push({
            stageOrder: i + 1,
            ratio: st.ratio,
            subj_expr: st.subj_expr,
            cutoffScore: st.cutoff_score,
            translation: { valid: false, reason: '非學測（術科／檢定）關卡，請另行檢核', subjects: stageSubjs, canonicalExpr: st.subj_expr },
            diffScore: null,
            stdMargin: null,
            isBottleneck: false,
            nonGsat: true
          });
          continue;
        }

        var trans = translateScore(userScores, st.subj_expr, config.targetYear, hy, index.percentiles);
        if (!trans.valid) {
          yearValid = false;
          (trans.missingSubjects || []).forEach(function (ms) {
            if (missingExamSubjects.indexOf(ms) === -1) missingExamSubjects.push(ms);
          });
          stageResults.push({
            stageOrder: i + 1,
            ratio: st.ratio,
            subj_expr: st.subj_expr,
            cutoffScore: st.cutoff_score,
            translation: trans,
            diffScore: null,
            stdMargin: null,
            isBottleneck: false
          });
          continue;
        }

        var nSubj = Math.max(1, trans.subjects.length);
        var diffScore = round2(trans.equivalentScore - st.cutoff_score);
        var stdMargin = round2(diffScore / Math.sqrt(nSubj));
        var sr = {
          stageOrder: i + 1,
          ratio: st.ratio,
          subj_expr: st.subj_expr,
          cutoffScore: st.cutoff_score,
          translation: trans,
          diffScore: diffScore,
          stdMargin: stdMargin,
          isBottleneck: false,
          tieTriggered: st.tie_triggered === 'Y',
          notes: st.notes
        };
        stageResults.push(sr);
        if (bottleneck === null || stdMargin < bottleneck.stdMargin) {
          bottleneck = sr;
        }
      }

      if (bottleneck) bottleneck.isBottleneck = true;

      // 檢查最後一關超額篩選
      var lastHist = histStages[histStages.length - 1];
      var lastResult = stageResults[stageResults.length - 1];
      if (lastHist && lastHist.tie_triggered === 'Y') {
        anyTieTriggered = true;
        if (yearValid && lastResult && lastResult.stdMargin !== null && Math.abs(lastResult.stdMargin) <= config.tieNearThreshold) {
          if (lastHist.tie_subj_expr && lastHist.tie_cutoff_score !== null) {
            var tieTrans = translateScore(userScores, lastHist.tie_subj_expr, config.targetYear, hy, index.percentiles);
            if (tieTrans.valid) {
              var tieDiff = round2(tieTrans.equivalentScore - lastHist.tie_cutoff_score);
              var tiePassed = tieDiff >= 0;
              if (!tiePassed) {
                yearTiePenalty = config.tiePenalty;
                anyTieRisk = true;
              }
              tieDetail = {
                subj_expr: lastHist.tie_subj_expr,
                cutoffScore: lastHist.tie_cutoff_score,
                equivalentScore: tieTrans.equivalentScore,
                diffScore: tieDiff,
                passed: tiePassed,
                penaltyApplied: yearTiePenalty
              };
            }
          } else {
            anyTieRisk = true;
            tieDetail = {
              subj_expr: '歷年曾進超額篩選（官方未公布超額級分，邊緣須留意）',
              cutoffScore: null,
              passed: false,
              penaltyApplied: 0
            };
          }
        }
      }

      var rawYearMargin = bottleneck ? bottleneck.stdMargin : null;
      var adjYearMargin = rawYearMargin !== null ? round2(rawYearMargin - yearTiePenalty) : null;

      // 若 116 科目異動為 blocking，仍保留明細供參考，但該年度不應當作無誤差預測依據
      if (yearValid && adjYearMargin !== null) {
        var w = config.yearWeights[hy] || 0.2;
        weightedMarginSum += adjYearMargin * w;
        activeWeightSum += w;
      }

      yearDetails.push({
        year: hy,
        valid: yearValid,
        stages: stageResults,
        bottleneck: bottleneck,
        rawYearMargin: rawYearMargin,
        tiePenalty: yearTiePenalty,
        adjustedMargin: adjYearMargin,
        tieDetail: tieDetail
      });
    });

    var finalMargin = activeWeightSum > 0 ? round2(weightedMarginSum / activeWeightSum) : null;

    // 決定落點分級
    var tier = 'changed';
    var bottleneckSummary = '';
    if (!reqResult.passed) {
      tier = 'unqualified';
      bottleneckSummary = reqResult.failures[0] || '檢定未通過';
    } else if (changeInfo.isBlocking) {
      tier = 'changed';
      bottleneckSummary = changeInfo.reasons[0] || '篩選結構異動，請謹慎對照';
    } else if (finalMargin === null) {
      tier = 'changed';
      bottleneckSummary = missingExamSubjects.length > 0
        ? '缺乏報考科目：' + missingExamSubjects.join('、')
        : '無可比對的歷年資料';
    } else {
      if (finalMargin >= config.safeMin) tier = 'safe';
      else if (finalMargin >= config.stableMin) tier = 'stable';
      else if (finalMargin >= config.dreamMin) tier = 'dream';
      else tier = 'high_risk';

      var latestYear = yearDetails.find(function (yd) { return yd.valid && yd.bottleneck; });
      if (latestYear && latestYear.bottleneck) {
        var bn = latestYear.bottleneck;
        var sign = bn.diffScore >= 0 ? '+' : '';
        bottleneckSummary = latestYear.year + ' 瓶頸：' + bn.subj_expr + '（倍率 ' + bn.ratio + '）等效差 ' + sign + bn.diffScore + ' 級分';
      }
      if (anyTieRisk) {
        bottleneckSummary += '｜⚠️ 超額踩線';
      }
    }

    var diffMetrics = computeDifficultyMetrics(resolved.historyByYear, config.historyYears, index.percentiles);

    return {
      dept: dept,
      deptCode: dept.dept_code,
      tier: tier,
      tierMeta: TIER_META[tier],
      finalMargin: finalMargin,
      difficultyScore: diffMetrics.difficultyScore,
      avgThreshold: diffMetrics.avgThreshold,
      thresholdSubjCount: diffMetrics.thresholdSubjCount,
      thresholdCutoff: diffMetrics.thresholdCutoff,
      thresholdChain: diffMetrics.thresholdChain,
      thresholdSummary: diffMetrics.thresholdSummary,
      minCutoffPct: diffMetrics.minCutoffPct,
      thresholdYear: diffMetrics.thresholdYear,
      thresholdExpr: diffMetrics.thresholdExpr,
      reqResult: reqResult,
      stages116: stages116,
      changeInfo: changeInfo,
      mappedFrom: resolved.mappedFrom,
      yearDetails: yearDetails,
      anyTieTriggered: anyTieTriggered,
      anyTieRisk: anyTieRisk,
      missingExamSubjects: missingExamSubjects,
      bottleneckSummary: bottleneckSummary
    };
  }

  /**
   * 批次評估全部校系並統計各區數量
   */
  function evaluateAll(userInput, dataset) {
    var index = buildDatasetIndex(dataset);
    var results = (dataset.departments || []).map(function (dept) {
      return evaluateDepartment(userInput, dept, index);
    });

    // 預設智慧排序：同落點區間內依 difficultyScore 由高到低（不浪費分數）
    results = sortResults(results, 'smart');

    var counts = {
      total: results.length,
      dream: 0,
      stable: 0,
      safe: 0,
      changed: 0,
      changedAny: 0,
      high_risk: 0,
      unqualified: 0
    };
    results.forEach(function (r) {
      counts[r.tier] = (counts[r.tier] || 0) + 1;
      if (r.changeInfo.isChanged) counts.changedAny += 1;
    });

    // 收集使用者各科在 116 的累計百分比供前端即時顯示
    var targetYear = index.config.targetYear;
    var targetTables = index.percentiles[targetYear] || {};
    var userPercentiles = {};
    SUBJECT_ORDER.forEach(function (s) {
      var val = userInput && userInput.scores ? userInput.scores[s] : null;
      if (val !== null && val !== undefined && val !== '' && targetTables[s]) {
        userPercentiles[s] = round2(getMidPercentile(targetTables[s], Number(val)));
      } else {
        userPercentiles[s] = null;
      }
    });

    return {
      config: index.config,
      standardsTarget: index.standards[targetYear] || {},
      userPercentiles: userPercentiles,
      counts: counts,
      results: results,
      index: index
    };
  }

  var KEYWORD_ALIASES = {
    '台大': '台灣大學',
    '師大': '台灣師範大學',
    '台師大': '台灣師範大學',
    '政大': '政治大學',
    '清大': '清華大學',
    '交大': '陽明交通大學',
    '陽交大': '陽明交通大學',
    '成大': '成功大學',
    '央大': '中央大學',
    '興大': '中興大學',
    '中山': '中山大學',
    '中正': '中正大學',
    '北大': '台北大學',
    '台科': '台灣科技大學',
    '北科': '台北科技大學',
    '海大': '台灣海洋大學',
    '資工': '資訊工程',
    '電機': '電機工程',
    '資管': '資訊管理',
    '財金': '財務金融',
    '財管': '財務管理',
    '企管': '企業管理',
    '國企': '國際企業',
    '國貿': '國際貿易',
    '生科': '生命科學',
    '生技': '生物科技',
    '中文': '中國文學',
    '外文': '外國語文',
    '應數': '應用數學',
    '化工': '化學工程',
    '土木': '土木工程',
    '機械': '機械工程',
    '醫檢': '醫學檢驗',
    '物治': '物理治療',
    '職治': '職能治療',
    '公衛': '公共衛生',
    '心理': '心理學',
    '社工': '社會工作'
  };

  function normalizeText(str) {
    return String(str == null ? '' : str).toLowerCase().replace(/臺/g, '台');
  }

  function splitKeywords(str) {
    return normalizeText(str)
      .split(/[\s,，、;；]+/)
      .map(function (t) { return t.trim(); })
      .filter(Boolean);
  }

  /**
   * 多維度篩選器（純函式）：支援多選保留（Include）、多選扣除（Exclude）、多詞關鍵字與排除關鍵字
   * 規則：
   * - keyword：空格／逗號分隔多詞，全部須命中（AND）；支援「台／臺」通用與常見簡稱（如 台大→台灣大學、資工→資訊工程）
   * - excludeKeyword：任一排除詞命中即剔除（OR）
   * - 公私立／地區／學群：若 Include 非空須至少命中一項；若 Exclude 非空，命中任一即剔除（扣除優先）
   */
  function matchesFilters(item, filters) {
    var f = filters || {};
    var d = item && item.dept ? item.dept : item;
    if (!d) return false;

    var haystack = normalizeText(
      [d.dept_code, d.school_name, d.dept_name, d.study_group, d.region, d.special_flag].join(' ')
    );

    var incWords = splitKeywords(f.keyword);
    for (var i = 0; i < incWords.length; i++) {
      var iw = incWords[i];
      var iAlias = KEYWORD_ALIASES[iw];
      if (haystack.indexOf(iw) === -1 && (!iAlias || haystack.indexOf(iAlias) === -1)) {
        return false;
      }
    }

    var excWords = splitKeywords(f.excludeKeyword);
    for (var j = 0; j < excWords.length; j++) {
      var ew = excWords[j];
      var eAlias = KEYWORD_ALIASES[ew];
      if (haystack.indexOf(ew) !== -1 || (eAlias && haystack.indexOf(eAlias) !== -1)) {
        return false;
      }
    }

    var ppInc = f.publicPrivateInclude || [];
    var ppExc = f.publicPrivateExclude || [];
    if (ppInc.length > 0 && ppInc.indexOf(d.public_private) === -1) return false;
    if (ppExc.length > 0 && ppExc.indexOf(d.public_private) !== -1) return false;

    var rgInc = f.regionsInclude || [];
    var rgExc = f.regionsExclude || [];
    if (rgInc.length > 0 && rgInc.indexOf(d.region) === -1) return false;
    if (rgExc.length > 0 && rgExc.indexOf(d.region) !== -1) return false;

    var sgInc = f.studyGroupsInclude || [];
    var sgExc = f.studyGroupsExclude || [];
    if (sgInc.length > 0 || sgExc.length > 0) {
      var deptGroups = String(d.study_group || '')
        .split(/[,，、]/)
        .map(function (g) { return g.trim(); })
        .filter(Boolean);
      if (sgInc.length > 0) {
        var hitInc = deptGroups.some(function (g) { return sgInc.indexOf(g) !== -1; });
        if (!hitInc) return false;
      }
      if (sgExc.length > 0) {
        var hitExc = deptGroups.some(function (g) { return sgExc.indexOf(g) !== -1; });
        if (hitExc) return false;
      }
    }

    if (f.onlyChanged && item && item.changeInfo && !item.changeInfo.isChanged) return false;
    if (f.changeDirection && item && item.changeInfo) {
      var ci = item.changeInfo;
      if (f.changeDirection === 'structural' && !ci.isStructural) return false;
      if (f.changeDirection === 'favorable' && (ci.isStructural || !ci.hasFavorable)) return false;
      if (f.changeDirection === 'strict' && (ci.isStructural || !ci.hasStrict)) return false;
    }
    if (f.onlyNoExam && !(item && isNoOnSiteExam(item.dept))) return false;
    return true;
  }

  NS.Engine = {
    SUBJECT_ORDER: SUBJECT_ORDER,
    TIER_META: TIER_META,
    DIRECTION_META: DIRECTION_META,
    isNoOnSiteExam: isNoOnSiteExam,
    parseSubjects: parseSubjects,
    normalizeExpr: normalizeExpr,
    mergeSameRatioStages: mergeSameRatioStages,
    normalizeText: normalizeText,
    matchesFilters: matchesFilters,
    compareByDifficultyDesc: compareByDifficultyDesc,
    sortResults: sortResults,
    buildDatasetIndex: buildDatasetIndex,
    getMidPercentile: getMidPercentile,
    invertPercentileToScore: invertPercentileToScore,
    translateScore: translateScore,
    checkRequirements: checkRequirements,
    detectChanges: detectChanges,
    evaluateDepartment: evaluateDepartment,
    evaluateAll: evaluateAll
  };
})(window);
