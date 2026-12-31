/**
 * 116 學年度大學申請入學 — 6 志願排序、組合健康度評估與二階甄試撞期檢查
 * 掛載命名空間：window.GSAT116.Wishlist
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});
  var MAX_WISHLIST = 6;

  // 區域距離分群（用於相鄰日期跨區提醒）
  var REGION_CLUSTER = {
    '北北基': 1,
    '桃竹苗': 2,
    '中彰投': 3,
    '雲嘉南': 4,
    '高屏': 5,
    '宜花東離島': 6
  };

  /**
   * 統一委派至 Engine.isNoOnSiteExam，確保篩選器、時間軸 .no-exam 與日期排序規則 100% 一致
   */
  function isNoExamInterview(dept) {
    if (NS.Engine && typeof NS.Engine.isNoOnSiteExam === 'function') {
      return NS.Engine.isNoOnSiteExam(dept);
    }
    if (!dept) return false;
    var note = String(dept.exam_date_note || '').trim();
    if (!note) return false;
    return note.indexOf('沒有舉辦') !== -1 ||
      note.indexOf('自由參加') !== -1 ||
      note.indexOf('免面試') !== -1 ||
      note.indexOf('僅書審') !== -1;
  }

  function parseIsoDate(dateStr) {
    if (!dateStr) return null;
    var parts = String(dateStr).trim().replace(/\//g, '-').split('-');
    if (parts.length !== 3) return null;
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return null;
    return Date.UTC(y, m - 1, d);
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '免到場';
    var parts = String(dateStr).trim().replace(/\//g, '-').split('-');
    if (parts.length !== 3) return dateStr;
    return Number(parts[1]) + '/' + Number(parts[2]);
  }

  function dayDiff(msA, msB) {
    return Math.round(Math.abs(msA - msB) / 86400000);
  }

  /**
   * 推薦志願排序：
   * 1. 分層順序：夢幻衝刺 → 穩健落點 → 安全保底 → 極高風險／未過檢定
   * 2. 「制度異動」校系依其 difficultyScore 穿插進對應層級（無歷史資料則保守排於穩健層）
   * 3. 同一層級內依 difficultyScore 由高到低排序（採計科數多者優先，無歷史資料排同層後方）
   */
  function recommendOrder(evaluatedItems) {
    var list = Array.isArray(evaluatedItems) ? evaluatedItems.slice() : [];
    var baseBand = { dream: 1, stable: 2, safe: 3, high_risk: 4, unqualified: 5 };

    function getScore(item) {
      return (item && item.difficultyScore !== null && item.difficultyScore !== undefined)
        ? item.difficultyScore
        : null;
    }

    function minScoreOfTier(tier) {
      var minVal = null;
      list.forEach(function (it) {
        if (it.tier !== tier) return;
        var s = getScore(it);
        if (s !== null && (minVal === null || s < minVal)) minVal = s;
      });
      return minVal;
    }

    var minDream = minScoreOfTier('dream');
    var minStable = minScoreOfTier('stable');
    var minSafe = minScoreOfTier('safe');

    // 先為每筆計算固定整數 effectiveBand，確保 comparator 100% 滿足傳遞性
    var wrapped = list.map(function (item) {
      var band;
      if (item.tier === 'changed') {
        var ds = getScore(item);
        if (ds === null) {
          band = 2; // 無歷史資料的新設／異動校系保守置於穩健層（同層排最後）
        } else if (minDream !== null && ds >= minDream) {
          band = 1;
        } else if (minStable !== null && ds >= minStable) {
          band = 2;
        } else if (minSafe !== null && ds >= minSafe) {
          band = 3;
        } else if (minDream !== null || minStable !== null || minSafe !== null) {
          band = 3;
        } else {
          band = 2;
        }
      } else {
        band = baseBand[item.tier] || 9;
      }
      return { item: item, band: band, score: getScore(item) };
    });

    wrapped.sort(function (a, b) {
      if (a.band !== b.band) return a.band - b.band;
      if (a.score === null && b.score !== null) return 1;
      if (a.score !== null && b.score === null) return -1;
      if (a.score !== null && b.score !== null && Math.abs(b.score - a.score) > 0.00001) {
        return b.score - a.score;
      }
      var ca = a.item.thresholdSubjCount || 0;
      var cb = b.item.thresholdSubjCount || 0;
      if (cb !== ca) return cb - ca;
      var ma = (a.item.finalMargin === null || a.item.finalMargin === undefined) ? -999 : a.item.finalMargin;
      var mb = (b.item.finalMargin === null || b.item.finalMargin === undefined) ? -999 : b.item.finalMargin;
      if (ma !== mb) return ma - mb;
      return String(a.item.deptCode || (a.item.dept && a.item.dept.dept_code) || '')
        .localeCompare(String(b.item.deptCode || (b.item.dept && b.item.dept.dept_code) || ''));
    });

    return wrapped.map(function (w) { return w.item; });
  }

  /**
   * 評估最多 6 個志願的梯隊健康度
   */
  function assessPortfolioHealth(evaluatedItems) {
    var counts = { dream: 0, stable: 0, safe: 0, changed: 0, structuralChanged: 0, high_risk: 0, unqualified: 0 };
    evaluatedItems.forEach(function (item) {
      counts[item.tier] = (counts[item.tier] || 0) + 1;
      var isStruct = item.changeInfo
        ? !!item.changeInfo.isBlocking
        : item.tier === 'changed';
      if (isStruct) counts.structuralChanged += 1;
    });

    var tips = [];
    var status = 'good';
    var label = '組合均衡';

    if (evaluatedItems.length === 0) {
      return { status: 'empty', label: '尚未選擇志願', counts: counts, tips: ['請於下方落點清單勾選最多 6 個校系加入志願分析。'] };
    }

    if (counts.unqualified > 0) {
      status = 'danger';
      label = '含未過檢定校系';
      tips.push('有 ' + counts.unqualified + ' 個志願未通過 116 五標／英聽檢定，建議替換避免浪費志願額度。');
    }
    if (counts.safe === 0) {
      if (status !== 'danger') status = 'warn';
      label = status === 'danger' ? label : '缺乏保底志願';
      tips.push('目前沒有「安全保底」校系，建議至少配置 1～2 個保底以降低落榜風險。');
    }
    if (counts.dream >= 4) {
      if (status === 'good') {
        status = 'warn';
        label = '配置偏激進';
      }
      tips.push('「夢幻衝刺」達 ' + counts.dream + ' 個，一階全軍覆沒風險偏高，可適度轉為穩健校系。');
    }
    if (counts.high_risk > 0) {
      if (status === 'good') {
        status = 'warn';
        label = '含極高風險志願';
      }
      tips.push('有 ' + counts.high_risk + ' 個「極高風險」校系，建議先檢視瓶頸關卡再決定是否保留。');
    }
    if (counts.structuralChanged > 2) {
      if (status === 'good') {
        status = 'warn';
        label = '不可比校系偏多';
      }
      tips.push('已選入 ' + counts.structuralChanged + ' 個「改科目／無歷年」不可直接比較校系（建議控制在 2 個以內），過度集中於難估門檻的志願可能提高落榜風險。');
    } else if (counts.structuralChanged > 0) {
      tips.push('有 ' + counts.structuralChanged + ' 個校系屬於「改科目／無歷年」無法直接比對，請務必對照簡章評估。');
    }
    if (counts.dream === 0 && counts.stable === 0 && counts.changed === 0 && counts.safe === evaluatedItems.length && counts.safe >= 1) {
      if (status === 'good') {
        status = 'info';
        label = '偏保守（全保底）';
      }
      tips.push('全部皆為安全保底，若目標更高可考慮加入 1～2 個夢幻衝刺校系。');
    }
    if (tips.length === 0) {
      tips.push('梯隊配置均衡（夢幻 ' + counts.dream + '、穩健 ' + counts.stable + '、保底 ' + counts.safe + '），建議再確認二階日期是否撞期。');
    }

    return { status: status, label: label, counts: counts, tips: tips };
  }

  /**
   * 檢查二階甄試日期撞期與跨區連續行程提醒
   * - 免面試／僅書審／無日期者不列入撞期
   * - hard ：單日完全重疊（同一天且至少一方為單日固定日期）
   * - soft ：多日區間交集（可協調不同梯次）
   * - info ：相鄰一天且跨遠距地區
   */
  function checkExamConflicts(deptList) {
    var conflicts = [];
    var entries = deptList.map(function (dept) {
      var noExam = isNoExamInterview(dept);
      var sMs = noExam ? null : parseIsoDate(dept.exam_date_start);
      var eMs = noExam ? null : (parseIsoDate(dept.exam_date_end) || sMs);
      if (sMs !== null && eMs !== null && eMs < sMs) {
        var tmp = sMs; sMs = eMs; eMs = tmp;
      }
      var isSingle = sMs !== null && eMs === sMs;
      return {
        dept: dept,
        noExam: noExam,
        startStr: dept.exam_date_start || '',
        endStr: dept.exam_date_end || dept.exam_date_start || '',
        startMs: sMs,
        endMs: eMs,
        isSingleDay: isSingle,
        dateLabel: noExam
          ? '免到場／自由參加'
          : (sMs === null
            ? '日期未公告'
            : (isSingle
              ? formatShortDate(dept.exam_date_start)
              : formatShortDate(dept.exam_date_start) + '–' + formatShortDate(dept.exam_date_end)))
      };
    });

    for (var i = 0; i < entries.length; i++) {
      for (var j = i + 1; j < entries.length; j++) {
        var a = entries[i];
        var b = entries[j];
        if (a.noExam || b.noExam || a.startMs === null || b.startMs === null) continue;

        var overlaps = a.startMs <= b.endMs && b.startMs <= a.endMs;
        if (overlaps) {
          var isHard = a.isSingleDay && b.isSingleDay;
          conflicts.push({
            level: isHard ? 'hard' : 'soft',
            icon: isHard ? '🔴' : '🟡',
            label: isHard ? '確定撞期' : '部分重疊／須協調梯次',
            deptA: a.dept,
            deptB: b.dept,
            dateA: a.dateLabel,
            dateB: b.dateLabel,
            message: isHard
              ? a.dept.school_name + a.dept.dept_name + ' 與 ' + b.dept.school_name + b.dept.dept_name + ' 皆在 ' + a.dateLabel + ' 甄試，無法同時應試。'
              : a.dept.school_name + a.dept.dept_name + '（' + a.dateLabel + '）與 ' + b.dept.school_name + b.dept.dept_name + '（' + b.dateLabel + '）區間重疊，報名後須留意協調梯次。'
          });
          continue;
        }

        // 未重疊但僅隔 0～1 天且跨遠距地區（如北北基↔高屏／宜花東離島）
        var gap = a.endMs < b.startMs ? dayDiff(a.endMs, b.startMs) : dayDiff(b.endMs, a.startMs);
        var cA = REGION_CLUSTER[a.dept.region] || 0;
        var cB = REGION_CLUSTER[b.dept.region] || 0;
        if (gap <= 1 && cA > 0 && cB > 0 && Math.abs(cA - cB) >= 3) {
          conflicts.push({
            level: 'info',
            icon: 'ℹ️',
            label: '跨區連續行程提醒',
            deptA: a.dept,
            deptB: b.dept,
            dateA: a.dateLabel,
            dateB: b.dateLabel,
            message: a.dept.school_name + '（' + a.dept.region + ' ' + a.dateLabel + '）與 ' + b.dept.school_name + '（' + b.dept.region + ' ' + b.dateLabel + '）相隔僅 ' + gap + ' 天，請預留高鐵／住宿時間。'
          });
        }
      }
    }

    var severityOrder = { hard: 1, soft: 2, info: 3 };
    conflicts.sort(function (x, y) { return severityOrder[x.level] - severityOrder[y.level]; });

    // 建立依日期排序之時間軸
    var timeline = entries.slice().sort(function (a, b) {
      if (a.noExam && !b.noExam) return 1;
      if (!a.noExam && b.noExam) return -1;
      if (a.startMs !== b.startMs) return (a.startMs || 0) - (b.startMs || 0);
      return (a.endMs || 0) - (b.endMs || 0);
    });

    var hardCount = conflicts.filter(function (c) { return c.level === 'hard'; }).length;
    var softCount = conflicts.filter(function (c) { return c.level === 'soft'; }).length;
    var infoCount = conflicts.filter(function (c) { return c.level === 'info'; }).length;

    return {
      conflicts: conflicts,
      timeline: timeline,
      hardCount: hardCount,
      softCount: softCount,
      infoCount: infoCount,
      hasBlockingConflict: hardCount > 0
    };
  }

  /**
   * 檢查 6 志願清單內是否存在「分組互斥（限擇一報名）」衝突
   * 直接讀取百科索引中的 mutual_exclusion_codes，無須等待分片載入
   */
  function checkMutualExclusions(deptList, encIndex) {
    var entries = (encIndex && encIndex.entries) || {};
    var alerts = [];
    var seenPair = {};

    for (var i = 0; i < deptList.length; i++) {
      for (var j = i + 1; j < deptList.length; j++) {
        var a = deptList[i];
        var b = deptList[j];
        var metaA = entries[a.dept_code];
        var metaB = entries[b.dept_code];
        var aExcl = (metaA && Array.isArray(metaA.mutual_exclusion_codes)) ? metaA.mutual_exclusion_codes : [];
        var bExcl = (metaB && Array.isArray(metaB.mutual_exclusion_codes)) ? metaB.mutual_exclusion_codes : [];

        if (aExcl.indexOf(b.dept_code) !== -1 || bExcl.indexOf(a.dept_code) !== -1) {
          var pairKey = a.dept_code < b.dept_code ? a.dept_code + '|' + b.dept_code : b.dept_code + '|' + a.dept_code;
          if (seenPair[pairKey]) continue;
          seenPair[pairKey] = true;
          var note = (metaA && metaA.enroll_restriction) || (metaB && metaB.enroll_restriction) || '依簡章規定兩組限擇一報名';
          alerts.push({
            level: 'exclusion',
            icon: '🚫',
            label: '分組互斥（限擇一報名）',
            deptA: a,
            deptB: b,
            message: a.school_name + a.dept_name + '（#' + a.dept_code + '）與 ' +
              b.school_name + b.dept_name + '（#' + b.dept_code + '）互斥：' + note
          });
        }
      }
    }
    return alerts;
  }

  /**
   * 建構專屬 6 志願 A4 列印報告資料模型（純函式、無 DOM 依賴，利於單元測試）
   * detailsByCode[code]：物件=已載入百科；null=確認尚未建檔；undefined=分片尚未預載
   * exploration（可選）：若傳入且具備可比對之興趣／探索結果，自動附加 explorationFit 摘要
   */
  function buildPrintReportData(evalItems, detailsByCode, encIndex, exploration) {
    var list = Array.isArray(evalItems) ? evalItems.slice(0, MAX_WISHLIST) : [];
    var dMap = detailsByCode && typeof detailsByCode === 'object' ? detailsByCode : {};
    var depts = list.map(function (x) { return x.dept; });
    var health = assessPortfolioHealth(list);
    var conflictResult = checkExamConflicts(depts);
    var exclusionAlerts = checkMutualExclusions(depts, encIndex);
    var explorationFit = (NS.Exploration && typeof NS.Exploration.summarizeWishlistFit === 'function')
      ? NS.Exploration.summarizeWishlistFit(list, exploration)
      : null;
    var hasUnloadedChunk = false;

    var entries = list.map(function (item, idx) {
      var code = item.dept.dept_code;
      var hasOwn = Object.prototype.hasOwnProperty.call(dMap, code);
      var detail = hasOwn ? dMap[code] : undefined;
      var detailStatus = 'loaded';
      if (detail === undefined) {
        detailStatus = 'unloaded';
        hasUnloadedChunk = true;
      } else if (detail === null) {
        detailStatus = 'missing';
      }
      return {
        rank: idx + 1,
        item: item,
        detail: (detail && typeof detail === 'object') ? detail : null,
        detailStatus: detailStatus
      };
    });

    return {
      isEmpty: list.length === 0,
      total: list.length,
      health: health,
      conflicts: conflictResult.conflicts,
      timeline: conflictResult.timeline,
      exclusionAlerts: exclusionAlerts,
      explorationFit: explorationFit,
      hasUnloadedChunk: hasUnloadedChunk,
      entries: entries
    };
  }

  NS.Wishlist = {
    MAX_WISHLIST: MAX_WISHLIST,
    isNoExamInterview: isNoExamInterview,
    recommendOrder: recommendOrder,
    assessPortfolioHealth: assessPortfolioHealth,
    checkExamConflicts: checkExamConflicts,
    checkMutualExclusions: checkMutualExclusions,
    buildPrintReportData: buildPrintReportData
  };
})(window);
