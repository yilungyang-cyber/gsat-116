/**
 * 116 學年度大學申請入學 — 特殊招生組別（扶弱／特定身分／公費／檢定／極少名額）辨識與說明模組
 * 掛載命名空間：window.GSAT116.SpecialTracks
 *
 * 資料來源基礎：唯讀盤點自 data/sample-data.js（2,008 校系）實際存在之組別名稱、名額與 special_flag。
 * 零外部套件依賴，完整支援 file:// 離線運作。
 */
(function (root) {
  'use strict';

  var NS = (root.GSAT116 = root.GSAT116 || {});

  var VALID_FILTER_MODES = ['all', 'hide_restricted', 'only_restricted'];

  var DISADVANTAGED_BASE_ELIGIBILITY =
    '通常限低收入戶、中低收入戶、特殊境遇家庭子女、經濟或文化不利（含新住民子女、偏遠／非山非市高中）等具相關證明文件者報考。';
  var DISADVANTAGED_BASE_RISK =
    '若資格審查未通過，可能直接取消報名或錄取資格且無法退還志願名額；且多與同系一般組互斥（限擇一組報名），務必確認資格後再選填。';
  var VERIFY_HINT =
    '請務必核對該校 116 學年度申請入學簡章分則「重要事項說明」與應繳資格證明清單，以官方最新規定為準。';

  // 扶弱／經濟或文化不利專組字典（涵蓋 116 資料庫實測全數 18 個校方具名計畫 + 願景計畫 + 預留旋坤揚帆）
  var TRACK_DICT = [
    {
      key: 'feiyuan',
      name: '國立臺北大學「飛鳶組」',
      category: 'disadvantaged',
      pattern: /飛鳶/,
      eligibility: '國立臺北大學扶弱招生專組，限符合經濟不利（低／中低收入戶、特境家庭、弱勢助學等）或文化不利資格之考生，須檢附指定證明。',
      summary: '為協助弱勢背景學生進入臺北大學法政、商管、人社與電資等學系之專設分組，各組名額多僅 1～2 人。'
    },
    {
      key: 'zhishan',
      name: '國立臺北教育大學「芝山組」',
      category: 'disadvantaged',
      pattern: /芝山/,
      eligibility: '國立臺北教育大學扶弱招生專組，限經濟不利或文化不利等符合簡章所定資格之學生報考，並須上傳證明文件審查。',
      summary: '為促進弱勢與多元背景學生入學之教育與科學相關專組，名額通常僅 2 人左右。'
    },
    {
      key: 'chengxing',
      name: '國立成功大學「成星招生」',
      category: 'disadvantaged',
      pattern: /成星/,
      eligibility: '國立成功大學「成星計畫」扶弱專組，限經濟不利（低／中低收入、特境、原住民、新住民子女等依簡章規定）學生報考。',
      summary: '依學院大類分甲～己組招生（含己組醫學系公費），提供獨立審查機制與就學扶助。'
    },
    {
      key: 'zhengxing',
      name: '國立政治大學「政星招生」',
      category: 'disadvantaged',
      pattern: /政星/,
      eligibility: '國立政治大學經濟不利學生入學管道，限符合簡章所定低／中低收入戶、特殊境遇等資格並具證明文件者報考。',
      summary: '分為甲組與乙組招生，入學後配合學校分流與生活輔導機制。'
    },
    {
      key: 'xuri',
      name: '國立清華大學「旭日招生」',
      category: 'disadvantaged',
      pattern: /旭日/,
      eligibility: '國立清華大學旭日計畫扶弱專組，限符合簡章經濟不利條件或特定逆境背景並檢附證明者報考。',
      summary: '依學院分甲～丁組（人文教育、科管、理工生科、電資院），入學後搭配導師輔導與獎助金。'
    },
    {
      key: 'xingyi',
      name: '國立中興大學「興翼招生」',
      category: 'disadvantaged',
      pattern: /興翼/,
      eligibility: '國立中興大學經濟不利學生扶弱專組，須具備低／中低收入戶、特境家庭或簡章規定之弱勢證明文件。',
      summary: '依領域分 A～F 組（商管、文史法律、化數、化材電資工程、生資農科、生技獸醫）。'
    },
    {
      key: 'nanxing',
      name: '國立中山大學「西灣南星」',
      category: 'disadvantaged',
      pattern: /西灣南星|南星/,
      eligibility: '國立中山大學西灣南星計畫，限經濟不利、偏鄉／非山非市高中或符合簡章指定文化不利條件之考生。',
      summary: '分 A～H 組（涵蓋文、管、理、工、海、社、西灣學院與醫學領域），部分組別名額僅 1～2 人。'
    },
    {
      key: 'tunmeng',
      name: '國立陽明交通大學「屯蒙招生」',
      category: 'disadvantaged',
      pattern: /屯蒙/,
      eligibility: '國立陽明交通大學經濟不利學生扶弱專組（含原相關弱勢扶助方案），限符合簡章經濟／文化不利證明條件者報考。',
      summary: '涵蓋電資、工程、理學生技、醫學與牙醫等組別（醫學／牙醫組名額極少，僅 2 人）。'
    },
    {
      key: 'xuankun',
      name: '國立陽明交通大學「旋坤揚帆」',
      category: 'disadvantaged',
      pattern: /旋坤|揚帆/,
      eligibility: '陽明交通大學扶弱招生專組，限符合簡章所定經濟不利或特定弱勢身分證明者報考。',
      summary: '為協助弱勢背景學生就讀之獨立招生組別。'
    },
    {
      key: 'chenguang',
      name: '國立臺灣師範大學「晨光招生」',
      category: 'disadvantaged',
      pattern: /晨光/,
      eligibility: '國立臺灣師範大學扶弱專組，限經濟不利、特殊境遇家庭或簡章指定弱勢資格之學生，須通過資格審查。',
      summary: '涵蓋學習科學、生科、光電、企管、表演藝術等學系，各組名額約 2～3 人。'
    },
    {
      key: 'sunflower',
      name: '國立中央大學「向日葵聯合招生」',
      category: 'disadvantaged',
      pattern: /向日葵/,
      eligibility: '國立中央大學扶弱聯合招生專組，限符合經濟不利或簡章所定特殊背景證明者報考。',
      summary: '分甲～戊組（電資、商管、理學、工程、人社），提供多元入學與配套助學輔導。'
    },
    {
      key: 'jiaxing',
      name: '國立中正大學「嘉星招生」',
      category: 'disadvantaged',
      pattern: /嘉星/,
      eligibility: '國立中正大學嘉星計畫扶弱專組，限符合經濟不利／文化不利等簡章指定資格並附證明文件者報考。',
      summary: '依學院大類分甲～辛組，協助不同學科專長之弱勢學生適性就讀。'
    },
    {
      key: 'hope',
      name: '國立臺灣大學「希望組」',
      category: 'disadvantaged',
      pattern: /希望組/,
      eligibility: '國立臺灣大學「希望入學／希望組」扶弱專組，限符合經濟或文化不利等條件之弱勢學生，且須檢附嚴格證明文件。',
      summary: '依領域分甲～辛組（文社法、地理生傳、理、生醫、工電資、經管、生農、醫牙），部分組別僅 2 人。'
    },
    {
      key: 'zhanyi',
      name: '國立暨南國際大學「展翼組」',
      category: 'disadvantaged',
      pattern: /展翼/,
      eligibility: '國立暨南國際大學搭配願景計畫之扶弱專組，限經濟不利（低／中低收入、特境、弱勢助學等）或偏鄉弱勢資格考生。',
      summary: '各系展翼組名額皆僅 1 人，與同系一般組互斥且分數參考性與一般生不同。'
    },
    {
      key: 'yangying',
      name: '國立彰化師範大學「揚鷹招生」',
      category: 'disadvantaged',
      pattern: /揚鷹/,
      eligibility: '國立彰化師範大學揚鷹計畫扶弱專組，限符合經濟不利或文化不利等簡章所定資格者報考。',
      summary: '分 A～E 組（教社、文、管理、理、工），協助弱勢學子適性發展。'
    },
    {
      key: 'xinhuo',
      name: '高雄醫學大學「薪火招生」',
      category: 'disadvantaged',
      pattern: /薪火/,
      eligibility: '高雄醫學大學扶弱專組，限符合簡章經濟不利或文化不利資格之考生，醫學／牙醫／藥學等系審查條件更為嚴格。',
      summary: '涵蓋醫學、牙醫、藥學、運醫及 B～F 組醫事／生科／公衛類學系，部分學系僅 1 人。'
    },
    {
      key: 'xinchuan',
      name: '馬偕醫學大學「薪傳組」',
      category: 'disadvantaged',
      pattern: /薪傳/,
      eligibility: '馬偕醫學大學扶弱招生專組，限符合簡章經濟不利或特定弱勢身分證明條件者報考。',
      summary: '涵蓋醫學、護理、聽語、視光與醫檢再生醫學等系，各組名額僅 1～2 人。'
    },
    {
      key: 'zhanchi',
      name: '臺北醫學大學「展翅組」',
      category: 'disadvantaged',
      pattern: /展翅/,
      eligibility: '臺北醫學大學扶弱招生專組，限符合低／中低收入戶、特境家庭等經濟不利證明之考生。',
      summary: '涵蓋醫學（展翅A）、牙醫（展翅B，名額 2 人）與 C～E 組。'
    },
    {
      key: 'xiangfei',
      name: '慈濟大學「翔飛組」',
      category: 'disadvantaged',
      pattern: /翔飛/,
      eligibility: '慈濟大學經濟不利／弱勢扶助專組，限符合簡章所定弱勢證明資格之考生報考。',
      summary: '分翔飛 A／B／C 組（醫技物治、藥學、護理），各組名額僅 1～2 人。'
    }
  ];

  function toQuotaNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    var n = Number(val);
    return isFinite(n) ? n : null;
  }

  function makeInfo(opts) {
    return {
      category: opts.category,
      subType: opts.subType || opts.category,
      trackKey: opts.trackKey,
      trackName: opts.trackName,
      badgeLabel: opts.badgeLabel,
      isRestricted: opts.category === 'disadvantaged' || opts.category === 'restricted',
      isTinyQuota: !!opts.isTinyQuota,
      quota: opts.quota,
      summary: opts.summary,
      eligibility: opts.eligibility,
      riskNote: opts.riskNote,
      verifyHint: VERIFY_HINT,
      extraTracks: opts.extraTracks || []
    };
  }

  /**
   * 辨識單一校系是否屬於特殊招生組別或極少名額（純函式）
   * 註：刻意不掃描 encEntry.enroll_restriction，避免一般組因備註提及「與飛鳶組／APCS組限擇一報名」而誤判。
   */
  function inspectSpecialTrack(dept, encEntry) {
    if (!dept || typeof dept !== 'object') return null;

    var school = String(dept.school_name || '').trim();
    var name = String(dept.dept_name || '').trim();
    var flag = String(dept.special_flag || '').trim();
    var quota = toQuotaNumber(dept.quota_116);
    var isTiny = quota !== null && quota <= 2;

    var hits = [];

    // 1. 具名扶弱專組（18 個實測計畫 + 預留旋坤揚帆）
    for (var i = 0; i < TRACK_DICT.length; i++) {
      var rule = TRACK_DICT[i];
      if (rule.pattern.test(name)) {
        hits.push(makeInfo({
          category: rule.category,
          subType: 'disadvantaged',
          trackKey: rule.key,
          trackName: rule.name,
          badgeLabel: '⚠ 扶弱專組',
          isTinyQuota: isTiny,
          quota: quota,
          summary: rule.summary,
          eligibility: rule.eligibility || DISADVANTAGED_BASE_ELIGIBILITY,
          riskNote: DISADVANTAGED_BASE_RISK + (isTiny ? ' 且本組名額僅 ' + quota + ' 人，歷年門檻與分數參考波動度高。' : '')
        }));
        break;
      }
    }

    // 2. 願景計畫（special_flag 標記，11 校 157 筆）
    if (/願景/.test(flag) || /願景計畫/.test(name)) {
      hits.push(makeInfo({
        category: 'disadvantaged',
        subType: 'disadvantaged',
        trackKey: 'vision',
        trackName: (school ? school + '「願景計畫」' : '願景計畫'),
        badgeLabel: '⚠ 扶弱專組',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '教育部「願景計畫」扶弱招生名額，多與校系既有架構搭配並提供經濟弱勢或在地偏鄉生獨立評量與獎助。',
        eligibility: '依各校 116 簡章規定，通常限低／中低收入戶、特殊境遇家庭或指定偏遠地區弱勢學生報考，須檢附證明文件。',
        riskNote: DISADVANTAGED_BASE_RISK + ' 若無相關資格證明請勿誤填。'
      }));
    }

    // 3. 公費生（綁約服務義務）
    if (/公費/.test(name)) {
      hits.push(makeInfo({
        category: 'restricted',
        subType: 'bonded',
        trackKey: 'public_expense',
        trackName: '公費生（服務綁約組）',
        badgeLabel: '⚠ 公費／綁約',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '就學期間享有公費補助（依醫學或師資培育類別而異），但畢業後負有指定地區、科別或學校之強制服務年限義務。',
        eligibility: '部分師資或重點科別公費生另設戶籍、族別或領域條件；報名前須詳閱分發與違約賠償條款。',
        riskNote: '錄取報到後通常涉及嚴格的綁約與賠償責任（服務年限未滿須按比例返還公費），請務必與家人充分確認志願與規劃。'
      }));
    }

    // 4. 其他特定身分組（預留原住民／離島／青年儲蓄帳戶／身障專組；排除社工系「老人、長照與身障組」）
    if (/原住民/.test(name)) {
      hits.push(makeInfo({
        category: 'restricted',
        subType: 'identity',
        trackKey: 'indigenous',
        trackName: '原住民專組',
        badgeLabel: '⚠ 特定身分',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '專供具原住民身分考生報考之獨立／外加組別。',
        eligibility: '須檢附戶籍謄本或其他法定原住民身分證明文件（部分組別另要求族語認證）。',
        riskNote: '非原住民身分考生無法報考，若誤填將遭取消資格。'
      }));
    }
    if (/離島/.test(name)) {
      hits.push(makeInfo({
        category: 'restricted',
        subType: 'identity',
        trackKey: 'offshore',
        trackName: '離島保送／專組',
        badgeLabel: '⚠ 特定身分',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '專供符合設籍及就學年限規定之離島地區考生報考。',
        eligibility: '通常須符合澎湖、金門、連江、蘭嶼、綠島或琉球等指定離島設籍與高中就讀年限要求。',
        riskNote: '資格不符者無法報考；部分離島醫事組另附返鄉服務義務。'
      }));
    }
    if (/青年儲蓄|青年教育/.test(name)) {
      hits.push(makeInfo({
        category: 'restricted',
        subType: 'identity',
        trackKey: 'youth_savings',
        trackName: '青年教育與就業儲蓄帳戶組',
        badgeLabel: '⚠ 特定身分',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '專供完成教育部「青年教育與就業儲蓄帳戶方案」體驗學習之學生報考。',
        eligibility: '須檢附教育部核發之方案體驗學習期滿證明與雙週誌等相關文件。',
        riskNote: '一般應屆高中畢業生未具此資格，誤填恐遭取消報名。'
      }));
    }
    if (!/長照與身障/.test(name) && /(身心障礙|身障)(生|專組|專班|外加)/.test(name)) {
      hits.push(makeInfo({
        category: 'restricted',
        subType: 'identity',
        trackKey: 'disability',
        trackName: '身心障礙專組',
        badgeLabel: '⚠ 特定身分',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '專供具法定身心障礙資格學生報考之組別。',
        eligibility: '須檢附有效期限內之身心障礙證明或鑑輔會核發文件。',
        riskNote: '不符身分資格者無法報考，請務必核對簡章說明。'
      }));
    }

    // 5. 特殊檢定組（APCS／資安組）— 非扶弱或特定戶籍，但需具備額外檢定門檻
    if (/\bAPCS\b/i.test(name)) {
      hits.push(makeInfo({
        category: 'cert',
        subType: 'cert',
        trackKey: 'apcs',
        trackName: 'APCS 檢定組',
        badgeLabel: 'APCS／檢定',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '以大學程式設計先修檢測（APCS）成績作為報名或篩選門檻之資訊專長組別。',
        eligibility: '通常須具備指定年度內之 APCS 觀念題與實作題最低級分，逾期或未達門檻不得報考。',
        riskNote: '與同系一般組多為互斥（限擇一報名），未達指定級分將直接喪失資格。'
      }));
    }
    if (/資安組|\(資安\)|（資安）/.test(name)) {
      hits.push(makeInfo({
        category: 'cert',
        subType: 'cert',
        trackKey: 'cybersec',
        trackName: '資安組（資安專長）',
        badgeLabel: 'APCS／檢定',
        isTinyQuota: isTiny,
        quota: quota,
        summary: '教育部資訊安全人才培育相關分組，強調資安競賽、檢定或先修課程經驗。',
        eligibility: '部分校系要求 APCS 成績、資安檢定或相關實作經歷（如金盾獎、AIS3、資安課程修習證明），各校門檻差異甚大。',
        riskNote: '多與同系一般組互斥且名額常僅 2～4 人，報名前請務必確認簡章是否要求特定檢定或經歷證明。'
      }));
    }

    // avoid unused variable lint
    void encEntry;

    if (hits.length > 0) {
      var primary = hits[0];
      if (hits.length > 1) {
        primary.extraTracks = hits.slice(1);
        // 若同時具備扶弱與公費（如成大成星己組 醫學系公費），在風險提示補充提醒
        var hasBonded = primary.extraTracks.some(function (t) { return t.subType === 'bonded'; });
        if (hasBonded && primary.riskNote.indexOf('服務年限') === -1) {
          primary.riskNote += ' 本組同時屬公費生，畢業後負有指定服務年限義務。';
        }
      }
      return primary;
    }

    // 6. 一般組但名額 ≤ 2 人之極少名額提醒
    if (isTiny) {
      return makeInfo({
        category: 'tiny_quota',
        subType: 'tiny_quota',
        trackKey: 'tiny_quota',
        trackName: '極少名額招生組別（' + quota + ' 人）',
        badgeLabel: '極少名額(1-2人)',
        isTinyQuota: true,
        quota: quota,
        summary: '本系（組）116 學年度核定名額僅 ' + quota + ' 人，屬極小額招生管道（常為雙聯學位、術科音樂、特色小眾分組等）。',
        eligibility: '請確認本組是否另設語言檢定、術科成績或修課背景要求（部分雙聯組另有高門檻英語或學費規劃需求）。',
        riskNote: '名額僅 ' + quota + ' 人時，只要少數高分考生報考或棄讀，歷年篩選級分即會大幅跳動，落點預測波動風險偏高，建議勿單獨當作保底。'
      });
    }

    return null;
  }

  function isRestrictedTrack(dept, encEntry) {
    var info = inspectSpecialTrack(dept, encEntry);
    return !!(info && info.isRestricted);
  }

  function normalizeFilterMode(val) {
    var s = String(val || 'all').trim();
    return VALID_FILTER_MODES.indexOf(s) !== -1 ? s : 'all';
  }

  /**
   * 特殊身分組篩選判斷（純函式）
   * mode: 'all' | 'hide_restricted' | 'only_restricted'
   */
  function matchesSpecialTrackFilter(dept, mode, encEntry) {
    var m = normalizeFilterMode(mode);
    if (m === 'all') return true;
    var restricted = isRestrictedTrack(dept, encEntry);
    if (m === 'hide_restricted') return !restricted;
    return restricted;
  }

  function countRestrictedInList(evaluatedItems, encIndex) {
    var list = Array.isArray(evaluatedItems) ? evaluatedItems : [];
    var entries = (encIndex && encIndex.entries) || {};
    var count = 0;
    list.forEach(function (it) {
      var dept = it && it.dept ? it.dept : it;
      var entry = dept && dept.dept_code ? entries[dept.dept_code] : null;
      if (isRestrictedTrack(dept, entry)) count += 1;
    });
    return count;
  }

  NS.SpecialTracks = {
    VALID_FILTER_MODES: VALID_FILTER_MODES,
    TRACK_DICT: TRACK_DICT,
    inspectSpecialTrack: inspectSpecialTrack,
    isRestrictedTrack: isRestrictedTrack,
    normalizeFilterMode: normalizeFilterMode,
    matchesSpecialTrackFilter: matchesSpecialTrackFilter,
    countRestrictedInList: countRestrictedInList
  };
})(window);
