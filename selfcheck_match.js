/* 자가진단 규칙 매칭(브라우저·node 공용). src/20_자가진단.py의 match_service와 같은 규칙이며 parity 시험으로 일치를 확인한다.
   LLM은 비교 결과에 쓰지 않는다. 입력은 저장·전송하지 않는다(네트워크·저장소 호출 없음). */
(function (root) {
  var BANDS = {"≤30": [0, 30], "30-50": [30, 50], "50-75": [50, 75], "75-100": [75, 100], "100-150": [100, 150], ">150": [150, Infinity]};
  var HH_KEYS = {
    "한부모": /한부모/, "독거": /독거|1인\s*가구|혼자/, "다자녀": /다자녀|두\s*자녀|세\s*자녀|[2-9]\s*자녀/, "조손": /조손|손자|손녀/,
    "영유아양육": /영아|영유아|출산|신생아|자녀\s*양육|양육|만\s*\d+\s*세\s*(?:미만|이하)\s*(?:의\s*)?(?:자녀|아동)/
  };
  var RES_CHECK = /\d+\s*(?:년|개월|일|세)|계속|현재|이상|이내|전입/;
  var AGE_DOWN_GROUPS = ["학생", "청소년"], AGE_DOWN_MIN = 30, CHILD_HH = ["한부모", "다자녀", "조손", "영유아양육"];
  var VERDICT = {possible: "조건상 해당될 가능성이 있음", check: "추가 확인이 필요함", unlikely: "입력 조건과 맞지 않을 가능성이 높음"};
  var DISCLAIMER = "조건을 비교한 참고 정보이며 최종 확인은 주민센터에서.";

  function matchService(user, s) {
    var cr = [];
    function add(k, st, n) { cr.push([k, st, n]); }
    if (s.scope === "지자체") {
      if (user.region === s.sido + " " + s.sgg) add("지역", "ok", s.sido + " " + s.sgg + " 서비스, 입력한 거주지와 같음");
      else add("지역", "no", s.sido + " " + s.sgg + " 서비스, 입력한 거주지와 다름");
    }
    if (s.residence !== null) {
      if (RES_CHECK.test(s.residence)) add("거주 조건", "check", "거주 기간·시점 등 입력하지 않은 요건이 있음");
      else add("거주 조건", "ok", "거주지 요건에 기간 조건이 없음");
    }
    if (s.ageMin !== null || s.ageMax !== null) {
      var lo = s.ageMin === null ? "" : String(s.ageMin), hi = s.ageMax === null ? "" : String(s.ageMax);
      var rng = lo + "~" + hi + "세";
      if ((s.ageMin !== null && user.age < s.ageMin) || (s.ageMax !== null && user.age > s.ageMax)) add("나이", "no", "요건 " + rng + ", 입력 나이 " + user.age + "세");
      else add("나이", "ok", "요건 " + rng + ", 입력 나이 " + user.age + "세");
    }
    var t = s.incType;
    if (t === "중위소득%") {
      if (s.incVal === null || user.income === "모름") add("소득", "check", "소득 기준 비율을 이 입력으로 판단하기 어려움");
      else {
        var b = BANDS[user.income], v = s.incVal;
        if (b[1] <= v) add("소득", "ok", "기준 중위소득 " + String(v) + "% 이하 요건, 입력 구간이 기준 안에 있음");
        else if (b[0] >= v) add("소득", "no", "기준 중위소득 " + String(v) + "% 이하 요건, 입력 구간이 기준을 넘음");
        else add("소득", "check", "기준 중위소득 " + String(v) + "% 이하 요건, 입력 구간이 기준에 걸쳐 있음");
      }
    } else if (t === "소득인정액" || t === "확인필요") {
      add("소득", "check", "소득인정액·수급자 여부 등 입력하지 않은 소득 요건이 있음");
    }
    if (s.household !== null) {
      var userHit = user.household.some(function (k) { return HH_KEYS[k].test(s.household); });
      var known = Object.keys(HH_KEYS).some(function (k) { return HH_KEYS[k].test(s.household); });
      if (userHit) add("가구형태", "ok", "입력한 가구형태가 요건과 맞음");
      else if (known) add("가구형태", "no", "요건의 가구형태가 입력과 맞지 않음");
      else add("가구형태", "check", "가구형태 요건을 입력 항목으로 판단하기 어려움");
    }
    if (s.disability) {
      if (user.disability) add("장애", "ok", "장애인 요건, 입력과 맞음");
      else add("장애", "no", "장애인 요건, 입력과 다름");
    }
    (s.target || []).forEach(function (t) {
      var g = t[0];
      var kid = user.household.some(function (k) { return CHILD_HH.indexOf(k) >= 0; });
      if (AGE_DOWN_GROUPS.indexOf(g) >= 0 && user.age >= AGE_DOWN_MIN && !kid) add("대상 확인", "no", g + " 대상 서비스, 입력 나이 " + user.age + "세와 맞지 않을 가능성이 높음");
      else add("대상 확인", "check", g + " 대상이 명시되어 입력 항목만으로 확인할 수 없음");
    });
    if (s.needCheck) add("구조화", "check", "구조화 단계에서 해석이 갈려 확인필요로 표시된 서비스");
    var st = cr.map(function (c) { return c[1]; });
    if (st.indexOf("no") < 0 && st.indexOf("check") < 0 && !cr.some(function (c) { return c[1] === "ok" && ["나이", "소득", "가구형태", "장애"].indexOf(c[0]) >= 0; })) {
      add("비교 조건", "check", "입력 항목(나이·소득·가구형태·장애)과 비교할 수 있는 요건이 구조화되어 있지 않음");
      st = cr.map(function (c) { return c[1]; });
    }
    var verdict = st.indexOf("no") >= 0 ? "unlikely" : (st.indexOf("check") >= 0 ? "check" : "possible");
    return {id: s.id, verdict: verdict, criteria: cr};
  }

  function runUser(user, svcs) {
    var by = {}; svcs.forEach(function (s) { by[s.id] = s; });
    var rank = {possible: 0, check: 1, unlikely: 2};
    var res = svcs.map(function (s) { return matchService(user, s); });
    function regRank(x) { if (x.scope === "지자체") return user.region === x.sido + " " + x.sgg ? 0 : 2; return 1; }
    function okN(r) { return r.criteria.filter(function (c) { return c[1] === "ok" && c[0] !== "지역"; }).length; }
    res.sort(function (a, b) {
      if (rank[a.verdict] !== rank[b.verdict]) return rank[a.verdict] - rank[b.verdict];
      if (okN(a) !== okN(b)) return okN(b) - okN(a);
      var ra = regRank(by[a.id]), rb = regRank(by[b.id]);
      if (ra !== rb) return ra - rb;
      return by[a.id].name < by[b.id].name ? -1 : (by[a.id].name > by[b.id].name ? 1 : 0);
    });
    return res;
  }

  var api = {matchService: matchService, runUser: runUser, VERDICT: VERDICT, DISCLAIMER: DISCLAIMER, BANDS: BANDS};
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SelfCheck = api;
})(typeof window !== "undefined" ? window : this);
