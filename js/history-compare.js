/**
 * 近三年（115／114／113）官方篩選標準與五標純參照比對模組（純函式、零 DOM 依賴）。
 * 僅供 UI 展開明細、科系詳情抽屜、A4 列印報告與單元測試使用；
 * 核心落點演算法仍維持 js/engine.js 之 115 基準，不影響任何預測分數。
 */
(function (root) {
  'use strict';

  var SUBJECT_ORDER = ['國', '英', '數A', '數B', '社', '自'];
  var REQ_FIELD_MAP = [
    ['req_ch', '國'],
    ['req_en', '英'],
    ['req_ma', '數A'],
    ['req_mb', '數B'],
    ['req_so', '社'],
    ['req_sc', '自']
  ];
  var YEAR_ROLE_LABELS = {
    115: '去年・計算基準',
    114: '前年',
    113: '大前年'
  };

  function normalizeSubjExpr(raw) {
    var s = String(raw || '').replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
    if (!s) return '';
    // 移除常見全名與括號，再依 SUBJECT_ORDER 穩定排序
    s = s.replace(/數學A/g, '數A').replace(/數學B/g, '數B')
      .replace(/國文/g, '國').replace(/英文/g, '英')
      .replace(/社會/g, '社').replace(/自然/g, '自')
      .replace(/[()]/g, '');
    var parts = s.split(/[+＋]/).filter(Boolean);
    if (!parts.length) return s;
    var allKnown = parts.every(function (p) { return SUBJECT_ORDER.indexOf(p) !== -1; });
    if (!allKnown) return parts.join('+');
    var uniq = [];
    parts.forEach(function (p) { if (uniq.indexOf(p) === -1) uniq.push(p); });
    uniq.sort(function (a, b) { return SUBJECT_ORDER.indexOf(a) - SUBJECT_ORDER.indexOf(b); });
    return uniq.join('+');
  }

  function getStages116(dept) {
    var raw = [];
    if (!dept) return raw;
    for (var i = 1; i <= 5; i++) {
      var subj = dept['m' + i + '_subj'];
      if (!subj) continue;
      raw.push({
        subj: normalizeSubjExpr(subj),
        ratio: dept['m' + i + '_ratio'] != null ? Number(dept['m' + i + '_ratio']) : null
      });
    }
    // 依 CAC 官方篩選規則：同倍率之單科／科目自動合併為同關相加項（例如 英(2.5),數A(2.5),自(2.5) -> 英+數A+自(2.5)）
    var grouped = [];
    var byRatio = {};
    raw.forEach(function (st) {
      if (st.ratio === null || isNaN(st.ratio)) {
        grouped.push(st);
        return;
      }
      var rKey = String(st.ratio);
      if (byRatio.hasOwnProperty(rKey)) {
        var existing = byRatio[rKey];
        existing.subj = normalizeSubjExpr(existing.subj + '+' + st.subj);
      } else {
        var node = { subj: st.subj, ratio: st.ratio };
        byRatio[rKey] = node;
        grouped.push(node);
      }
    });
    return grouped;
  }

  function extractAtomicSubjects(expr) {
    var norm = normalizeSubjExpr(expr);
    if (!norm) return [];
    return norm.split('+').filter(function (p) {
      return SUBJECT_ORDER.indexOf(p) !== -1;
    });
  }

  function getDeptSubjects116(dept) {
    var found = [];
    if (!dept) return found;
    REQ_FIELD_MAP.forEach(function (pair) {
      if (dept[pair[0]] && found.indexOf(pair[1]) === -1) {
        found.push(pair[1]);
      }
    });
    for (var i = 1; i <= 5; i++) {
      var subj = dept['m' + i + '_subj'];
      if (!subj) continue;
      extractAtomicSubjects(subj).forEach(function (tok) {
        if (found.indexOf(tok) === -1) found.push(tok);
      });
    }
    found.sort(function (a, b) { return SUBJECT_ORDER.indexOf(a) - SUBJECT_ORDER.indexOf(b); });
    return found;
  }

  /**
   * 判斷某歷年（114／113／115）篩選關卡的科目組合集合，是否與 116 簡章篩選科目組合不同。
   */
  function detectSubjectSetDiff(stages116, yearStages) {
    var set116 = [];
    (stages116 || []).forEach(function (st) {
      var k = normalizeSubjExpr(st && (st.subj || st.subj_expr));
      if (k && set116.indexOf(k) === -1) set116.push(k);
    });
    set116.sort();

    var setYr = [];
    (yearStages || []).forEach(function (st) {
      var k = normalizeSubjExpr(st && (st.subj_expr || st[0]));
      if (k && setYr.indexOf(k) === -1) setYr.push(k);
    });
    setYr.sort();

    if (!set116.length || !setYr.length) {
      return { isDifferent: false, set116: set116, setYear: setYr };
    }
    var diff = set116.length !== setYr.length || set116.some(function (k, idx) { return k !== setYr[idx]; });
    return { isDifferent: diff, set116: set116, setYear: setYr };
  }

  function getStandardForYear(year, subject, mainBenchmarks, extraData) {
    var yrStr = String(year);
    // 114 / 113 優先取獨立資料檔 meta.standards
    if (extraData && extraData.meta && extraData.meta.standards && Array.isArray(extraData.meta.standards[yrStr])) {
      var list = extraData.meta.standards[yrStr];
      for (var i = 0; i < list.length; i++) {
        if (list[i].subject === subject) return list[i];
      }
    }
    // 115（或回退）讀取主表 benchmarks
    if (Array.isArray(mainBenchmarks)) {
      for (var j = 0; j < mainBenchmarks.length; j++) {
        var b = mainBenchmarks[j];
        if (Number(b.year) === Number(year) && b.subject === subject) {
          return b;
        }
      }
    }
    return null;
  }

  function formatStagesCompactText(stages, tieTriggered, note) {
    if (!stages || !stages.length) {
      return note ? note : '';
    }
    var parts = stages.map(function (st) {
      var expr = st.subj_expr;
      var ratioTxt = (st.ratio !== null && st.ratio !== undefined && st.ratio !== '') ? ('(' + st.ratio + ')') : '';
      return expr + ratioTxt + '=' + st.cutoff_score;
    });
    return parts.join(' → ') + (tieTriggered ? ' *' : '');
  }

  /**
   * 建置單一校系的《近三年官方篩選標準對照（115／114／113）》資料結構。
   */
  function buildThreeYearComparison(dept, yearDetails115, mainBenchmarks, extraData) {
    var code = dept ? dept.dept_code : '';
    var stages116 = getStages116(dept);
    var extraRec = (extraData && extraData.d && code && extraData.d[code]) ? extraData.d[code] : null;
    var rows = [];

    // 115 學年度（來自評估結果 yearDetails 或空）
    var yd115 = null;
    if (Array.isArray(yearDetails115)) {
      for (var i = 0; i < yearDetails115.length; i++) {
        if (Number(yearDetails115[i].year) === 115) {
          yd115 = yearDetails115[i];
          break;
        }
      }
    }
    var s115 = (yd115 && Array.isArray(yd115.stages))
      ? yd115.stages.map(function (st) {
        return {
          subj_expr: st.subj_expr,
          ratio: st.ratio != null ? st.ratio : null,
          cutoff_score: st.cutoffScore != null ? st.cutoffScore : st.cutoff_score
        };
      })
      : [];
    var tie115 = !!(yd115 && (
      yd115.tieTriggered ||
      yd115.tieDetail ||
      (Array.isArray(yd115.stages) && yd115.stages.some(function (st) { return st && (st.tieTriggered === true || st.tie_triggered === 'Y'); }))
    ));
    var diff115 = detectSubjectSetDiff(stages116, s115);

    rows.push({
      year: 115,
      roleLabel: YEAR_ROLE_LABELS[115],
      isBaseline: true,
      hasRecord: s115.length > 0,
      stages: s115,
      tie: tie115,
      diffFrom116: diff115.isDifferent,
      oldCode: '',
      matchedBy: 'code',
      note: '',
      compactText: formatStagesCompactText(s115, tie115, '')
    });

    // 114 & 113 學年度（來自 window.GSAT_HISTORY_EXTRA）
    [114, 113].forEach(function (yr) {
      var rec = extraRec ? extraRec[String(yr)] : null;
      if (!rec) {
        rows.push({
          year: yr,
          roleLabel: YEAR_ROLE_LABELS[yr],
          isBaseline: false,
          hasRecord: false,
          stages: [],
          tie: false,
          diffFrom116: false,
          oldCode: '',
          matchedBy: '',
          note: '',
          compactText: ''
        });
        return;
      }
      var stList = Array.isArray(rec.s)
        ? rec.s.map(function (arr) {
          return {
            subj_expr: arr[0],
            ratio: arr[1] != null ? arr[1] : null,
            cutoff_score: arr[2]
          };
        })
        : [];
      var tie = rec.t === 1;
      var note = rec.n || '';
      var diffInfo = detectSubjectSetDiff(stages116, stList);
      var hasRec = stList.length > 0 || !!note;
      rows.push({
        year: yr,
        roleLabel: YEAR_ROLE_LABELS[yr],
        isBaseline: false,
        hasRecord: hasRec,
        stages: stList,
        tie: tie,
        diffFrom116: diffInfo.isDifferent,
        oldCode: rec.oc || '',
        matchedBy: rec.m === 'n' ? 'name' : 'code',
        note: note,
        compactText: formatStagesCompactText(stList, tie, note)
      });
    });

    // 該系實際採計科目的三年五標參考條
    var subjects = getDeptSubjects116(dept);
    var benchmarksBar = subjects.map(function (subj) {
      var byYear = {};
      [115, 114, 113].forEach(function (yr) {
        var b = getStandardForYear(yr, subj, mainBenchmarks, extraData);
        byYear[yr] = b ? { top: b.top, front: b.front, avg: b.avg, back: b.back, bottom: b.bottom } : null;
      });
      return { subject: subj, byYear: byYear };
    });

    return {
      deptCode: code,
      rows: rows,
      subjects: subjects,
      benchmarksBar: benchmarksBar,
      hasAnyExtra: rows.some(function (r) { return !r.isBaseline && r.hasRecord; })
    };
  }

  root.GSAT116 = root.GSAT116 || {};
  root.GSAT116.HistoryCompare = {
    SUBJECT_ORDER: SUBJECT_ORDER,
    normalizeSubjExpr: normalizeSubjExpr,
    getDeptSubjects116: getDeptSubjects116,
    getStandardForYear: getStandardForYear,
    detectSubjectSetDiff: detectSubjectSetDiff,
    buildThreeYearComparison: buildThreeYearComparison,
    formatStagesCompactText: formatStagesCompactText
  };
})(window);
