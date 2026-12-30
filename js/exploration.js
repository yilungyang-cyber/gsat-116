/**
 * 116 學年度大學申請入學 — 生涯探索導航（帶入校內測驗結果）
 * 掛載命名空間：window.GSAT116.Exploration
 *
 * 原則：
 * - 純規則式映射，僅協助使用者將學校輔導室測驗結果對應至既有 19 項合法 study_group。
 * - 不抄錄任何受著作權保護之官方測驗題目，零外部套件依賴，支援 file:// 離線運作。
 * - 所有資料僅暫存於本機瀏覽器，不會上傳至任何伺服器。
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});

  // 實測自 data/sample-data.js（2,008 校系）與 index.html / app.js 篩選器之全部 19 項合法學群標籤
  var STUDY_GROUPS = [
    '資訊', '工程', '數理化學', '醫藥衛生', '生命科學', '生物資源', '地球環境',
    '建築設計', '藝術', '社會心理', '大眾傳播', '外語', '文史哲', '教育',
    '法政', '管理', '財經', '遊憩運動', '其他'
  ];

  var STUDY_GROUP_SET = {};
  STUDY_GROUPS.forEach(function (g) { STUDY_GROUP_SET[g] = true; });

  // Holland 興趣六型（依序選取 1～3 碼：主碼權重最高，次碼與輔碼遞減）
  var HOLLAND_CODES = ['R', 'I', 'A', 'S', 'E', 'C'];

  var HOLLAND_META = {
    R: {
      code: 'R',
      name: '實用型',
      desc: '偏好動手實作、工具機械、空間建構與戶外現場任務',
      primary: ['工程', '建築設計', '生物資源'],
      secondary: ['資訊', '地球環境', '遊憩運動']
    },
    I: {
      code: 'I',
      name: '研究型',
      desc: '偏好數理分析、科學探究、實驗觀察與邏輯程式',
      primary: ['數理化學', '資訊', '生命科學'],
      secondary: ['醫藥衛生', '工程', '地球環境']
    },
    A: {
      code: 'A',
      name: '藝術型',
      desc: '偏好視覺美感、文字創作、設計表現與多元媒體',
      primary: ['藝術', '建築設計', '大眾傳播'],
      secondary: ['外語', '文史哲']
    },
    S: {
      code: 'S',
      name: '社會型',
      desc: '偏好助人關懷、教學引導、人際溝通與社會議題',
      primary: ['教育', '社會心理', '醫藥衛生'],
      secondary: ['遊憩運動', '外語', '法政']
    },
    E: {
      code: 'E',
      name: '企業型',
      desc: '偏好領導協調、商業策略、說服表達與市場規劃',
      primary: ['管理', '財經', '法政'],
      secondary: ['大眾傳播', '遊憩運動']
    },
    C: {
      code: 'C',
      name: '事務型',
      desc: '偏好條理歸納、數據核對、制度流程與精準執行',
      primary: ['財經', '管理', '資訊'],
      secondary: ['法政', '教育']
    }
  };

  // 多元性向優勢向度（使用者對照校內輔導室報告勾選 2～3 項較突出者）
  var APTITUDE_DIMENSIONS = [
    { key: '語文推理', hint: '善於歸納文意、邏輯論證與語意推論' },
    { key: '數字推理', hint: '對數量關係、公式運算與數據規律敏銳' },
    { key: '抽象推理', hint: '擅長辨識圖形規則、系統架構與問題拆解' },
    { key: '空間關係', hint: '能快速想像立體旋轉、平面配置與視覺比例' },
    { key: '機械推理', hint: '易理解物理受力、機構連動與實作原理' },
    { key: '知覺速度與確度', hint: '核對資訊迅速確實、對細節差異敏感' },
    { key: '語文／詞語理解', hint: '詞彙掌握豐富、閱讀理解與表達精準' }
  ];

  var APTITUDE_SET = {};
  APTITUDE_DIMENSIONS.forEach(function (d) { APTITUDE_SET[d.key] = true; });

  var APTITUDE_FALLBACK_GROUPS = {
    '語文推理': ['法政', '文史哲', '大眾傳播'],
    '數字推理': ['財經', '資訊', '數理化學'],
    '抽象推理': ['資訊', '數理化學', '工程'],
    '空間關係': ['建築設計', '工程', '藝術'],
    '機械推理': ['工程', '地球環境', '生物資源'],
    '知覺速度與確度': ['財經', '管理', '醫藥衛生'],
    '語文／詞語理解': ['外語', '文史哲', '教育']
  };

  var MAX_HOLLAND = 3;
  var MAX_APTITUDES = 3;
  var CODE_WEIGHTS = [
    { primary: 6, secondary: 3 }, // 主碼
    { primary: 4, secondary: 2 }, // 次碼
    { primary: 2, secondary: 1 }  // 輔碼
  ];

  function getDefaultExploration() {
    return {
      hollandCodes: [],
      flatProfile: false,
      aptitudes: [],
      explorationGroups: []
    };
  }

  function uniqueValid(arr, validSet, maxLen, upperCase) {
    if (!Array.isArray(arr)) return [];
    var seen = {};
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var v = String(arr[i] == null ? '' : arr[i]).trim();
      if (upperCase) v = v.toUpperCase();
      if (v && validSet[v] && !seen[v]) {
        seen[v] = true;
        out.push(v);
        if (maxLen && out.length >= maxLen) break;
      }
    }
    return out;
  }

  var HOLLAND_SET = {};
  HOLLAND_CODES.forEach(function (c) { HOLLAND_SET[c] = true; });

  /**
   * 正規化並容錯清理測驗結果物件（相容舊版備份或缺失／畸形欄位）
   */
  function normalizeExploration(raw) {
    var def = getDefaultExploration();
    if (!raw || typeof raw !== 'object') return def;

    return {
      hollandCodes: uniqueValid(raw.hollandCodes, HOLLAND_SET, MAX_HOLLAND, true),
      flatProfile: !!raw.flatProfile,
      aptitudes: uniqueValid(raw.aptitudes, APTITUDE_SET, MAX_APTITUDES, false),
      explorationGroups: uniqueValid(raw.explorationGroups, STUDY_GROUP_SET, STUDY_GROUPS.length, false)
    };
  }

  function hasActiveExploration(exploration) {
    var ex = normalizeExploration(exploration);
    return ex.hollandCodes.length > 0 ||
      ex.aptitudes.length > 0 ||
      ex.explorationGroups.length > 0 ||
      ex.flatProfile;
  }

  function hasMatchableGroups(exploration) {
    var ex = normalizeExploration(exploration);
    return ex.hollandCodes.length > 0 || ex.explorationGroups.length > 0;
  }

  function splitDeptGroups(dept) {
    return String((dept && dept.study_group) || '')
      .split(/[,，、]/)
      .map(function (g) { return g.trim(); })
      .filter(Boolean);
  }

  function hasAny(list, targets) {
    for (var i = 0; i < targets.length; i++) {
      if (list.indexOf(targets[i]) !== -1) return true;
    }
    return false;
  }

  /**
   * 規則式交叉分析：「興趣代碼 × 性向優勢」產生 1～3 句白話跨領域建議
   */
  function buildCrossInsights(ex) {
    var codes = ex.hollandCodes;
    var apts = ex.aptitudes;
    var insights = [];
    var warnings = [];

    var hasCode = function (arr) { return hasAny(codes, arr); };
    var hasApt = function (arr) { return hasAny(apts, arr); };

    if (ex.flatProfile) {
      warnings.push('你已勾選「各型分數很接近（平坦型）」，代表興趣多元且仍在探索中，不建議僅憑單一類型硬篩掉其他學群，可先保留較廣的候選範圍。');
    }

    // 雙向分歧偵測
    if (codes.length > 0 && apts.length > 0) {
      var primaryCode = codes[0];
      var interestPeopleArt = (primaryCode === 'A' || primaryCode === 'S' || primaryCode === 'E') && !hasCode(['R', 'I']);
      var interestTech = (primaryCode === 'R' || primaryCode === 'I') && !hasCode(['A', 'S', 'E']);
      var aptAllTech = apts.every(function (a) {
        return a === '空間關係' || a === '機械推理' || a === '數字推理' || a === '抽象推理';
      });
      var aptAllVerbal = apts.every(function (a) {
        return a === '語文推理' || a === '語文／詞語理解';
      });

      if (interestPeopleArt && aptAllTech) {
        warnings.push('你的興趣代碼偏人文／互動／創意，但性向優勢集中在數理或空間推理；建議保留雙向候選，善用跨領域學系發揮優勢。');
      } else if (interestTech && aptAllVerbal) {
        warnings.push('你的興趣代碼偏實用／研究，但性向優勢集中在語文類向度；建議保留雙向候選，同步比較法政、大眾傳播或科學傳播等方向。');
      }
    }

    // 規則式交叉建議（完整整合興趣代碼、多元性向與學系探索量表，互不覆蓋）
    var hasAptInsight = false;
    function pushCross(text) {
      if (insights.length < 3 && insights.indexOf(text) === -1) {
        insights.push(text);
        hasAptInsight = true;
      }
    }

    if (hasCode(['A']) && hasApt(['空間關係', '機械推理', '數字推理', '抽象推理'])) {
      pushCross('你具備藝術型興趣與空間／數理優勢，建議一併探索「建築設計」、工業設計（工程）或數位媒體設計（資訊／藝術）等跨界領域。');
    }
    if (hasCode(['S', 'E']) && hasApt(['數字推理', '知覺速度與確度'])) {
      pushCross('互動或企業傾向搭配數字／細節優勢，建議同步比較「財經」、資訊管理（資訊／管理）與工業工程（工程）等兼顧人際與數據的學群。');
    }
    if (hasCode(['S']) && hasApt(['語文推理', '語文／詞語理解'])) {
      pushCross('社會互動興趣結合語文推理／理解優勢，建議同步比較「教育」、「社會心理」、「法政」與「大眾傳播」等重視溝通、輔導與倡議的領域。');
    }
    if (hasCode(['I']) && hasApt(['語文推理', '語文／詞語理解'])) {
      pushCross('研究分析興趣結合語文理解優勢，除了純數理與資訊外，也可關注「社會心理」、「法政」或科學傳播（大眾傳播）等強調論證的科系。');
    }
    if (hasCode(['I']) && hasApt(['空間關係', '機械推理']) && !hasCode(['A'])) {
      pushCross('研究分析傾向搭配空間／機械優勢，建議將「工程」、「建築設計」與「地球環境」列入探索清單，觀察理論與實體應用的結合。');
    }
    if (hasCode(['R']) && hasApt(['抽象推理', '數字推理', '空間關係'])) {
      pushCross('實用操作傾向結合抽象／數理或空間推理，適合延伸探索「資訊」、「工程」、「建築設計」或智慧製造相關領域。');
    }
    if (hasCode(['R']) && hasApt(['機械推理']) && !hasApt(['抽象推理', '數字推理', '空間關係'])) {
      pushCross('實用操作傾向搭配機械推理優勢，與「工程」（機械、車輛、航太、機電）及「生物資源」等實作應用學群高度吻合。');
    }
    if (hasCode(['S']) && hasApt(['空間關係', '機械推理', '抽象推理'])) {
      pushCross('助人關懷傾向搭配空間／分析優勢，不妨留意「醫藥衛生」（如物理治療、職能治療、醫學影像）或數位學習設計等方向。');
    }
    if (hasCode(['E']) && hasApt(['語文推理', '語文／詞語理解'])) {
      pushCross('企業規劃興趣結合語文表達優勢，建議同時比較「大眾傳播」、「外語」商管應用與「法政」等重視溝通協商的學群。');
    }
    if (hasCode(['A']) && hasApt(['語文推理', '語文／詞語理解']) && !hasCode(['S', 'E'])) {
      pushCross('藝術創作興趣結合語文優勢，除了設計表現外，也能延伸探索「文史哲」、「外語」與「大眾傳播」等內容策展與敘事學群。');
    }
    if (hasCode(['C']) && hasApt(['抽象推理', '數字推理', '空間關係'])) {
      pushCross('條理事務傾向搭配邏輯／數字優勢，除了「財經」與「管理」外，也可評估「資訊」與資料科學（數理化學）等進階方向。');
    }
    if (hasCode(['C']) && hasApt(['知覺速度與確度', '語文推理', '語文／詞語理解']) && !hasApt(['抽象推理', '數字推理', '空間關係'])) {
      pushCross('條理事務傾向結合細心確度／語文優勢，適合評估「財經」、「法政」、「管理」與「教育」等強調規範與文書整合的學群。');
    }
    if (hasCode(['I']) && hasApt(['數字推理', '抽象推理']) && !hasCode(['R'])) {
      pushCross('研究分析興趣結合數字／抽象推理優勢，非常適合深入評估「數理化學」、「資訊」與「工程」等重視建模與演算法的核心領域。');
    }

    // 只要勾選了多元性向且尚未有對應性向建議，強制補上一則性向優勢建議（不被學系探索覆蓋）
    if (apts.length > 0 && !hasAptInsight) {
      var aptSug = [];
      var seenApt = {};
      apts.forEach(function (a) {
        (APTITUDE_FALLBACK_GROUPS[a] || []).forEach(function (g) {
          if (!seenApt[g]) {
            seenApt[g] = true;
            aptSug.push(g);
          }
        });
      });
      insights.push('多元性向優勢（' + apts.join('、') + '）特別對應「' + aptSug.slice(0, 4).join('、') + '」等學群，建議與興趣代碼交叉比對。');
      hasAptInsight = true;
    }

    // 若僅有興趣代碼（尚未勾選性向）
    if (insights.length === 0 && codes.length > 0 && apts.length === 0) {
      if (ex.flatProfile) {
        insights.push('各型分數接近時，可先挑出最感興趣的 2～3 個領域各試讀數間科系百科，再對照多元性向報告補齊優勢向度。');
      } else {
        var firstMeta = HOLLAND_META[codes[0]];
        insights.push('目前以「' + codes.join('') + '」（主碼：' + firstMeta.name + '）對應主要學群；建議再勾選 2～3 項多元性向優勢，獲得更貼近你的跨領域建議。');
      }
    }

    // 學系探索量表（高三直通）：獨立整合說明，不會吃掉興趣或性向建議
    if (ex.explorationGroups.length > 0) {
      if (codes.length > 0 || apts.length > 0) {
        insights.push('已整合學系探索量表直選學群（' + ex.explorationGroups.join('、') + '）並列於核心推薦最前順位，同時保留興趣與性向的延伸方向供交叉比較。');
      } else {
        insights.push('已直接帶入你從學系探索量表選出的 ' + ex.explorationGroups.length + ' 個目標學群（' + ex.explorationGroups.join('、') + '），建議同時檢視相近學群以免錯失替代方案。');
      }
    } else if (insights.length === 0 && ex.flatProfile) {
      insights.push('目前尚未限定興趣代碼，建議先依學測優勢科目與科目喜好，廣泛瀏覽 3～4 個有好奇心的學群。');
    }

    return {
      insights: insights.slice(0, 4),
      warnings: warnings
    };
  }

  /**
   * 計算 Holland 代碼之加權學群分數（純函式）
   */
  function computeHollandGroups(codes) {
    if (!Array.isArray(codes) || codes.length === 0) {
      return { primary: [], secondary: [], scores: {} };
    }
    var scores = {};
    codes.forEach(function (code, idx) {
      var meta = HOLLAND_META[code];
      var w = CODE_WEIGHTS[idx];
      if (!meta || !w) return;
      meta.primary.forEach(function (g) {
        scores[g] = (scores[g] || 0) + w.primary;
      });
      meta.secondary.forEach(function (g) {
        scores[g] = (scores[g] || 0) + w.secondary;
      });
    });

    var ranked = Object.keys(scores).sort(function (a, b) {
      if (scores[b] !== scores[a]) return scores[b] - scores[a];
      return STUDY_GROUPS.indexOf(a) - STUDY_GROUPS.indexOf(b);
    });

    var primary = [];
    var secondary = [];
    ranked.forEach(function (g) {
      var sc = scores[g];
      if (sc >= 6) {
        primary.push(g);
      } else if (sc >= 3) {
        secondary.push(g);
      }
    });

    // 若多碼組合下 primary 過少（防呆），保底至少取最高分前 3 項
    if (primary.length === 0 && ranked.length > 0) {
      primary = ranked.slice(0, 3);
      secondary = ranked.slice(3, 7);
    }

    return {
      primary: primary,
      secondary: secondary.slice(0, 6),
      scores: scores
    };
  }

  /**
   * 核心純函式：由測驗結果取得推薦學群與跨領域建議
   * 回傳：{ primaryGroups, secondaryGroups, insights, warnings }
   */
  function getRecommendedGroups(exploration) {
    var ex = normalizeExploration(exploration);
    var hollandRes = computeHollandGroups(ex.hollandCodes);
    var primary = [];
    var primarySet = {};

    // 大學學系探索量表（高三直通）直接置於主要推薦最前順位
    ex.explorationGroups.forEach(function (g) {
      if (STUDY_GROUP_SET[g] && !primarySet[g]) {
        primarySet[g] = true;
        primary.push(g);
      }
    });

    hollandRes.primary.forEach(function (g) {
      if (STUDY_GROUP_SET[g] && !primarySet[g]) {
        primarySet[g] = true;
        primary.push(g);
      }
    });

    var secondary = hollandRes.secondary.filter(function (g) {
      return STUDY_GROUP_SET[g] && !primarySet[g];
    });

    var cross = buildCrossInsights(ex);

    return {
      primaryGroups: primary,
      secondaryGroups: secondary,
      insights: cross.insights,
      warnings: cross.warnings
    };
  }

  /**
   * 判斷單一校系卡片是否吻合使用者的興趣或探索學群，回傳低飽和微標籤資訊
   */
  function matchDeptExploration(dept, exploration, cachedRec) {
    var ex = normalizeExploration(exploration);
    if (!hasMatchableGroups(ex) || !dept) return null;

    var deptGroups = splitDeptGroups(dept);
    if (deptGroups.length === 0) return null;

    // 1. 優先比對高三「學系探索量表」直選學群
    if (ex.explorationGroups.length > 0) {
      var expHits = deptGroups.filter(function (g) {
        return ex.explorationGroups.indexOf(g) !== -1;
      });
      if (expHits.length > 0) {
        return {
          kind: 'explore',
          label: '✦ 符合探索',
          tooltip: '屬於你在學系探索量表選定的學群：' + expHits.join('、'),
          matchedGroups: expHits
        };
      }
    }

    // 2. 比對 Holland 興趣代碼對應學群
    if (ex.hollandCodes.length > 0) {
      var hollandRes = computeHollandGroups(ex.hollandCodes);
      var priHits = deptGroups.filter(function (g) {
        return hollandRes.primary.indexOf(g) !== -1;
      });
      if (priHits.length > 0) {
        return {
          kind: 'interest',
          label: '✦ 符合興趣',
          tooltip: '符合興趣代碼 ' + ex.hollandCodes.join('/') + ' 的主要對應學群：' + priHits.join('、'),
          matchedGroups: priHits
        };
      }
      // 保留擴充：若未來需區分次要對應，仍提供柔和提示；介面主標籤統一採低飽和「✦ 符合興趣」
      var secHits = deptGroups.filter(function (g) {
        return hollandRes.secondary.indexOf(g) !== -1;
      });
      if (secHits.length > 0) {
        return {
          kind: 'interest_secondary',
          label: '✦ 符合興趣',
          tooltip: '符合興趣代碼 ' + ex.hollandCodes.join('/') + ' 的延伸對應學群：' + secHits.join('、'),
          matchedGroups: secHits
        };
      }
    }

    // 避免未使用參數警告（若外部傳入 cachedRec 可未來複用）
    void cachedRec;
    return null;
  }

  /**
   * 產生 6 志願與列印報告用之「探索吻合分佈」摘要
   * 未輸入可比對之測驗結果，或志願為空時回傳 null（介面完全隱藏）
   */
  function summarizeWishlistFit(evaluatedItems, exploration) {
    var ex = normalizeExploration(exploration);
    var items = Array.isArray(evaluatedItems) ? evaluatedItems : [];
    if (!hasMatchableGroups(ex) || items.length === 0) return null;

    var rec = getRecommendedGroups(ex);
    var hollandRes = computeHollandGroups(ex.hollandCodes);
    var allHollandGroups = hollandRes.primary.concat(hollandRes.secondary);

    var matchedCount = 0;
    var exploreCount = 0;
    var interestCount = 0;
    var coveredSet = {};

    items.forEach(function (it) {
      var dept = it && it.dept ? it.dept : it;
      var m = matchDeptExploration(dept, ex, rec);
      if (m) {
        matchedCount += 1;
        if (m.kind === 'explore') exploreCount += 1;
        else interestCount += 1;
        m.matchedGroups.forEach(function (g) { coveredSet[g] = true; });
      }
    });

    var coveredGroups = rec.primaryGroups.filter(function (g) { return !!coveredSet[g]; });
    var uncoveredGroups = rec.primaryGroups.filter(function (g) { return !coveredSet[g]; });

    // 若主要推薦皆已涵蓋，補檢查次要興趣潛力學群
    if (uncoveredGroups.length === 0 && allHollandGroups.length > 0) {
      uncoveredGroups = rec.secondaryGroups.filter(function (g) { return !coveredSet[g]; }).slice(0, 3);
    }

    var sourceParts = [];
    if (ex.hollandCodes.length > 0) sourceParts.push('興趣代碼 ' + ex.hollandCodes.join('/'));
    if (ex.explorationGroups.length > 0) sourceParts.push('學系探索（' + ex.explorationGroups.slice(0, 3).join('、') + (ex.explorationGroups.length > 3 ? '等' : '') + '）');
    var sourceLabel = sourceParts.join(' ＋ ');

    var text = items.length + ' 個志願中，有 ' + matchedCount + ' 個符合你的' + sourceLabel + ' 對應學群';
    if (uncoveredGroups.length > 0) {
      text += '；尚未涵蓋但具探索潛力的方向：' + uncoveredGroups.slice(0, 4).join('、') + '。';
    } else {
      text += '；主要對應學群皆已納入目前志願中。';
    }

    return {
      total: items.length,
      matchedCount: matchedCount,
      exploreCount: exploreCount,
      interestCount: interestCount,
      sourceLabel: sourceLabel,
      coveredGroups: coveredGroups,
      uncoveredGroups: uncoveredGroups,
      text: text
    };
  }

  /**
   * 結果區上方的柔和狀態提示文案
   */
  function getStatusBannerText(exploration) {
    var ex = normalizeExploration(exploration);
    if (!hasActiveExploration(ex)) return '';

    if (ex.flatProfile && ex.hollandCodes.length === 0 && ex.explorationGroups.length === 0) {
      return '已標記為「各型分數接近（平坦型）」，所有校系維持完整顯示，建議搭配興趣與性向報告廣泛探索。';
    }
    if (ex.hollandCodes.length > 0 && ex.explorationGroups.length > 0) {
      return '已依學系探索量表與興趣代碼（' + ex.hollandCodes.join('/') + '）標記符合校系，未符合者仍正常顯示以免錯失跨領域機會。';
    }
    if (ex.explorationGroups.length > 0) {
      return '已依大學學系探索量表結果（' + ex.explorationGroups.join('、') + '）標記符合校系，未符合者仍正常顯示以免錯失跨領域機會。';
    }
    if (ex.hollandCodes.length > 0) {
      return '已依興趣代碼（' + ex.hollandCodes.join('/') + '）標記符合校系，未符合者仍正常顯示以免錯失跨領域機會。';
    }
    return '已記錄你的多元性向優勢（' + ex.aptitudes.join('、') + '），可展開「探索導航」查看跨領域建議或搭配興趣代碼使用。';
  }

  /**
   * 判斷使用者是否已輸入任一科有效學測級分（純函式）
   */
  function hasUserScores(scores) {
    if (!scores || typeof scores !== 'object') return false;
    var subjs = ['國', '英', '數A', '數B', '社', '自'];
    for (var i = 0; i < subjs.length; i++) {
      var v = scores[subjs[i]];
      if (v !== null && v !== undefined && v !== '' && isFinite(Number(v))) {
        return true;
      }
    }
    return false;
  }

  /**
   * 統計指定學群在目前落點評估結果中的筆數分佈（純函式）
   * 回傳：{ [group]: { total, dream, stable, safe, fitCount, changed, high_risk, unqualified } }
   */
  function computeGroupBreakdown(evaluatedItems, groups) {
    var items = Array.isArray(evaluatedItems) ? evaluatedItems : [];
    var targetGroups = Array.isArray(groups) ? groups : STUDY_GROUPS;
    var stats = {};
    targetGroups.forEach(function (g) {
      stats[g] = { total: 0, dream: 0, stable: 0, safe: 0, fitCount: 0, changed: 0, high_risk: 0, unqualified: 0 };
    });

    items.forEach(function (it) {
      var dept = it && it.dept ? it.dept : it;
      var tier = (it && it.tier) || '';
      var dGroups = splitDeptGroups(dept);
      for (var i = 0; i < dGroups.length; i++) {
        var g = dGroups[i];
        var bucket = stats[g];
        if (!bucket) continue;
        bucket.total += 1;
        if (tier && bucket[tier] !== undefined) bucket[tier] += 1;
        if (tier === 'stable' || tier === 'safe') bucket.fitCount += 1;
      }
    });

    return stats;
  }

  /**
   * 由推薦學群挑選 4～6 個「代表探索校系快覽」小卡（純函式、不載入任何百科分片）
   * - 分散不同大學（school_name）優先，並盡量涵蓋多個推薦學群。
   * - hasScores === true 時優先配置：夢幻衝刺 1～2 個 + 穩健/安全 3～4 個。
   * - hasScores === false 時依學群與名額代表性挑選，提示輸入級分即可查看落點層級。
   */
  function pickSampleDepartments(evaluatedItems, exploration, opts) {
    var options = opts || {};
    var limit = Math.max(1, Math.min(6, Number(options.limit) || 6));
    var scoresPresent = options.hasScores !== undefined ? !!options.hasScores : hasUserScores(options.scores);
    var items = Array.isArray(evaluatedItems) ? evaluatedItems : [];
    var ex = normalizeExploration(exploration);
    var rec = getRecommendedGroups(ex);
    var primary = rec.primaryGroups;
    var secondary = rec.secondaryGroups;
    var fallbackPoolGroups = primary.length > 0 ? primary : secondary;

    if (items.length === 0 || (primary.length === 0 && secondary.length === 0)) {
      return { hasScores: scoresPresent, items: [] };
    }

    function firstMatchingGroup(dept, groupList) {
      var dgs = splitDeptGroups(dept);
      for (var i = 0; i < dgs.length; i++) {
        if (groupList.indexOf(dgs[i]) !== -1) return dgs[i];
      }
      return '';
    }

    var primaryCandidates = [];
    var secondaryCandidates = [];
    items.forEach(function (it) {
      var dept = it && it.dept ? it.dept : it;
      if (!dept || !dept.dept_code) return;
      var pg = firstMatchingGroup(dept, fallbackPoolGroups);
      if (pg) {
        primaryCandidates.push({ evalItem: it, dept: dept, matchedGroup: pg, isPrimary: true });
        return;
      }
      var sg = firstMatchingGroup(dept, secondary);
      if (sg) {
        secondaryCandidates.push({ evalItem: it, dept: dept, matchedGroup: sg, isPrimary: false });
      }
    });

    var hasEncIndex = options.encIndex && options.encIndex.entries;
    function hasEnc(dept) {
      return !!(hasEncIndex && options.encIndex.entries[dept.dept_code]);
    }

    function marginVal(it) {
      return (it && it.finalMargin !== null && it.finalMargin !== undefined && isFinite(it.finalMargin))
        ? Number(it.finalMargin)
        : null;
    }

    function quotaVal(dept) {
      var q = Number(dept && dept.quota_116);
      return isFinite(q) ? q : 0;
    }

    var picked = [];
    var usedCodes = {};
    var usedSchools = {};
    var groupCounts = {};

    function canTake(cand, allowSameSchool) {
      var code = cand.dept.dept_code;
      if (usedCodes[code]) return false;
      if (!allowSameSchool && usedSchools[cand.dept.school_name]) return false;
      return true;
    }

    function takeFromPool(pool, maxTake, sorter) {
      if (maxTake <= 0 || picked.length >= limit || pool.length === 0) return;
      var sorted = pool.slice().sort(function (a, b) {
        // 先偏好尚未出現的學群，增加橫向多樣性
        var ga = groupCounts[a.matchedGroup] || 0;
        var gb = groupCounts[b.matchedGroup] || 0;
        if (ga !== gb) return ga - gb;
        return sorter(a, b);
      });

      var taken = 0;
      for (var pass = 0; pass < 2 && taken < maxTake && picked.length < limit; pass++) {
        var allowRepeatSchool = pass === 1;
        for (var i = 0; i < sorted.length && taken < maxTake && picked.length < limit; i++) {
          var cand = sorted[i];
          if (!canTake(cand, allowRepeatSchool)) continue;
          // 第二輪僅在已無足夠不重複學校時允許，且優先維持多元學群
          picked.push({
            dept: cand.dept,
            tier: cand.evalItem.tier || '',
            tierMeta: cand.evalItem.tierMeta || null,
            finalMargin: cand.evalItem.finalMargin !== undefined ? cand.evalItem.finalMargin : null,
            matchedGroup: cand.matchedGroup
          });
          usedCodes[cand.dept.dept_code] = true;
          usedSchools[cand.dept.school_name] = true;
          groupCounts[cand.matchedGroup] = (groupCounts[cand.matchedGroup] || 0) + 1;
          taken += 1;
        }
      }
    }

    var encThenQuota = function (a, b) {
      var ea = hasEnc(a.dept) ? 1 : 0;
      var eb = hasEnc(b.dept) ? 1 : 0;
      if (eb !== ea) return eb - ea;
      return quotaVal(b.dept) - quotaVal(a.dept);
    };

    if (scoresPresent) {
      var pool = primaryCandidates.slice();
      var makeTierSort = function (target) {
        return function (a, b) {
          var ma = marginVal(a.evalItem);
          var mb = marginVal(b.evalItem);
          if (target === 'dream') {
            // 夢幻：邊際越接近 0（越有機會衝刺）優先
            if (ma !== null && mb !== null && Math.abs(mb - ma) > 0.001) return mb - ma;
          } else if (target === 'stable') {
            // 穩健：優先靠近 +0.3 左右之主力區
            if (ma !== null && mb !== null) {
              var da = Math.abs(ma - 0.3);
              var db = Math.abs(mb - 0.3);
              if (Math.abs(da - db) > 0.001) return da - db;
            }
          } else if (target === 'safe') {
            // 安全：優先 +1.0～+2.5 較不浪費分數之保底區
            if (ma !== null && mb !== null) {
              var sa = Math.abs(ma - 1.5);
              var sb = Math.abs(mb - 1.5);
              if (Math.abs(sa - sb) > 0.001) return sa - sb;
            }
          }
          return encThenQuota(a, b);
        };
      };

      var dreamPool = pool.filter(function (c) { return c.evalItem.tier === 'dream'; });
      var stablePool = pool.filter(function (c) { return c.evalItem.tier === 'stable'; });
      var safePool = pool.filter(function (c) { return c.evalItem.tier === 'safe'; });
      var changedPool = pool.filter(function (c) { return c.evalItem.tier === 'changed'; });

      takeFromPool(dreamPool, 2, makeTierSort('dream'));
      takeFromPool(stablePool, 2, makeTierSort('stable'));
      takeFromPool(safePool, 2, makeTierSort('safe'));

      // 若某一梯隊筆數不足，依穩健 → 安全 → 夢幻 → 異動 → 延伸學群補滿至 limit
      if (picked.length < limit) takeFromPool(stablePool, limit - picked.length, makeTierSort('stable'));
      if (picked.length < limit) takeFromPool(safePool, limit - picked.length, makeTierSort('safe'));
      if (picked.length < limit) takeFromPool(dreamPool, limit - picked.length, makeTierSort('dream'));
      if (picked.length < limit) takeFromPool(changedPool, limit - picked.length, encThenQuota);
      if (picked.length < limit && secondaryCandidates.length > 0) {
        var secFit = secondaryCandidates.filter(function (c) {
          return c.evalItem.tier === 'stable' || c.evalItem.tier === 'safe' || c.evalItem.tier === 'dream';
        });
        takeFromPool(secFit, limit - picked.length, encThenQuota);
      }
      if (picked.length < limit) {
        takeFromPool(pool.filter(function (c) { return c.evalItem.tier !== 'unqualified'; }), limit - picked.length, encThenQuota);
      }

      // 顯示順序：夢幻 → 穩健 → 安全 → 異動 → 其他
      var tierRank = { dream: 1, stable: 2, safe: 3, changed: 4, high_risk: 5, unqualified: 6 };
      picked.sort(function (a, b) {
        var ra = tierRank[a.tier] || 9;
        var rb = tierRank[b.tier] || 9;
        if (ra !== rb) return ra - rb;
        return String(a.dept.school_name).localeCompare(String(b.dept.school_name));
      });
    } else {
      // 未輸入級分：平均取自主要推薦學群，分散不同大學並優先有百科／名額較大之代表校系
      takeFromPool(primaryCandidates, limit, encThenQuota);
      if (picked.length < limit) {
        takeFromPool(secondaryCandidates, limit - picked.length, encThenQuota);
      }
    }

    return {
      hasScores: scoresPresent,
      items: picked.slice(0, limit)
    };
  }

  /**
   * 驗證模組內所有映射表之學群名稱是否皆存在於傳入之合法清單（供單元測試使用）
   */
  function validateMapping(legalGroups) {
    var legalSet = {};
    (legalGroups || STUDY_GROUPS).forEach(function (g) { legalSet[g] = true; });
    var invalid = [];

    function check(group, source) {
      if (!legalSet[group]) invalid.push({ group: group, source: source });
    }

    STUDY_GROUPS.forEach(function (g) { check(g, 'STUDY_GROUPS'); });
    HOLLAND_CODES.forEach(function (code) {
      var m = HOLLAND_META[code];
      m.primary.forEach(function (g) { check(g, 'HOLLAND_META.' + code + '.primary'); });
      m.secondary.forEach(function (g) { check(g, 'HOLLAND_META.' + code + '.secondary'); });
    });
    Object.keys(APTITUDE_FALLBACK_GROUPS).forEach(function (k) {
      APTITUDE_FALLBACK_GROUPS[k].forEach(function (g) { check(g, 'APTITUDE_FALLBACK_GROUPS.' + k); });
    });

    return { valid: invalid.length === 0, invalidGroups: invalid };
  }

  NS.Exploration = {
    STUDY_GROUPS: STUDY_GROUPS,
    HOLLAND_CODES: HOLLAND_CODES,
    HOLLAND_META: HOLLAND_META,
    APTITUDE_DIMENSIONS: APTITUDE_DIMENSIONS,
    MAX_HOLLAND: MAX_HOLLAND,
    MAX_APTITUDES: MAX_APTITUDES,
    getDefaultExploration: getDefaultExploration,
    normalizeExploration: normalizeExploration,
    hasActiveExploration: hasActiveExploration,
    hasMatchableGroups: hasMatchableGroups,
    getRecommendedGroups: getRecommendedGroups,
    hasUserScores: hasUserScores,
    computeGroupBreakdown: computeGroupBreakdown,
    pickSampleDepartments: pickSampleDepartments,
    matchDeptExploration: matchDeptExploration,
    summarizeWishlistFit: summarizeWishlistFit,
    getStatusBannerText: getStatusBannerText,
    validateMapping: validateMapping
  };
})(window);
