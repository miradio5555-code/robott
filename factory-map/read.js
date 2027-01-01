// =====================================================
// «Карта фабрик»: разбор вставленного текста. Человек копирует сообщение из WeChat, визитку или объявление целиком,
// карта сама раскладывает его по полям. Всё считается на устройстве: текст никуда не отправляется.
//
// U.fmapRead(text) → { name, address, phone, wechat, person, url, product, kind, lat, lng } — только то, что нашлось
//   kind — код товара из U.fmapKinds (по словам в тексте), product — товар словами самого сообщения
// Проверка: tests/fmap_read_test.mjs
// =====================================================
(function (U) {
  "use strict";
  // код, китайское слово, по чему узнаём
  var KINDS = U.fmapKinds = [["cloth", "服装", /服[装饰]|制衣|毛[衣织]|针织|时装|牛仔|内衣|连衣裙|одежд|плать|свитер|трикотаж|джинс|clothing|garment|apparel|knit|quần áo/i], ["shoes", "鞋", /鞋|обув|кроссов|shoe|sneaker|giày/i],
    ["furn", "家具", /家[具私]|沙发|мебел|диван|furniture|sofa|nội thất/i], ["toys", "玩具", /玩具|игруш|\btoys?\b|đồ chơi/i], ["cosm", "化妆品", /化妆|美妆|日化|护肤|косметик|cosmetic|mỹ phẩm/i], ["bags", "箱包", /箱包|皮具|手袋|背包|皮革|сумк|рюкзак|кожгал|\bbags?\b|leather|túi xách/i],
    ["light", "灯饰", /灯[饰具]|照明|светильн|освещен|ламп|lighting|\blamps?\b|đèn/i], ["appl", "家电", /家电|电器|бытов[а-я]+ техник|appliance|điện gia dụng/i], ["fabric", "面料", /面料|布[料艺行]|纺织|ткан|fabric|textile|\bvải\b/i], ["dish", "陶瓷", /陶瓷|餐具|瓷[器砖]|посуд|керамик|ceramic|tableware|gốm/i],
    ["pack", "包装", /包装|纸箱|印刷|упаков|packag|bao bì/i], ["tools", "五金", /五金|工具|模具|инструмент|металлоиздел|hardware|\btools?\b|dụng cụ/i], ["elec", "电子", /电子|数码|手机|蓝牙|электрон|гаджет|electronic|gadget|điện tử/i]];

  var LAB = { name: /^(?:公司名称|公司名|厂名|工厂名称|公司|工厂|名称|название|фабрика|компания|company(?: name)?|factory(?: name)?|name|tên(?: công ty)?)\s*[:：]\s*/i,
    address: /^(?:公司地址|工厂地址|厂址|详细地址|地址|адрес|address|addr?|địa chỉ)\s*[.:：]\s*/i, product: /^(?:主营(?:产品|业务)?|主要产品|经营范围|产品|生产|производит|товары?|дела[её]т|делают|продукция|products?|main products?|sản phẩm)\s*[:：]\s*/i,
    person: /^(?:联系人|контакт(?:ное лицо)?|имя|contact(?: person)?|người liên hệ)\s*[:：]\s*/i };
  var ORG = /(?:有限责任公司|股份有限公司|有限公司|制衣厂|加工厂|工厂|厂|工作室|商行|经营部|公司)$/, PLACE = /省|市|区|县|镇|街道|大道|路|街|巷|号|村|社区|工业[区园城]|科技园|栋|楼|室|座/g;
  function clean(s) { return String(s || "").replace(/^[\s,，;；。.\-—•·*【\]]+|[\s,，;；。\-—•·*】]+$/g, ""); }

  U.fmapRead = function (text) {
    var t = String(text || "").replace(/\r/g, "").replace(/\u00a0|\u3000/g, " ").replace(/[\u200b-\u200f\ufeff]/g, ""), out = {}, m;
    if (!t.trim()) return out;
    m = t.match(/https?:\/\/[^\s，。；）)】"<>]+/i); if (m) { out.url = m[0]; t = t.replace(/https?:\/\/[^\s，。；）)】"<>]+/gi, "\n"); }
    // координаты: «22.948, 113.927» или наоборот; соседние числа вроде цены не берём
    m = ((out.url || "") + " " + t).match(/(?:^|[^\d.])(\d{2,3}\.\d{3,})\s*(?:,|，|%2C|\s)\s*(\d{2,3}\.\d{3,})/i);
    if (m) { var a = +m[1], b = +m[2], lat = a < b ? a : b, lng = a < b ? b : a; if (lat >= 15 && lat <= 54 && lng >= 73 && lng <= 136) { out.lat = lat; out.lng = lng; t = t.replace(m[1], " ").replace(m[2], " "); } }

    var same = /微信同号|手机同号|同微信|wechat same/i.test(t);
    m = t.match(/(?:^|[^\d])(?:\+?86[\s-]?)?(1[3-9]\d)[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)/); if (m) out.phone = m[1] + m[2] + m[3]; else { m = t.match(/(?:^|[^\d])((?:\+?86[\s-]?)?0\d{2,3}[\s-]?\d{7,8})(?!\d)/); if (m) out.phone = m[1].trim(); }
    m = t.match(/(?:微信号?|we\s?chat(?:\s*id)?|вичат|\bwx|\bvx)\s*[:：]?\s*([A-Za-z][-_A-Za-z0-9]{5,19}|1[3-9]\d{9})/i); if (m && !/^(wechat|weixin)$/i.test(m[1])) out.wechat = m[1]; else if (same && out.phone) out.wechat = out.phone;

    // телефоны и WeChat больше не нужны: в название и адрес попасть не должны
    var body = t.replace(/(?:电话|手机|联系方式|联系电话|тел(?:ефон)?|phone|tel|mobile|điện thoại)?\.?\s*[:：]?\s*(?:\+?86[\s-]?)?(?:1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}|0\d{2,3}[\s-]?\d{7,8})(?!\d)/gi, "\n").replace(/(?:微信号?|we\s?chat(?:\s*id)?|вичат|\bwx|\bvx)\s*(?:同号)?\s*[:：]?\s*(?:[A-Za-z][-_A-Za-z0-9]{5,19})?/gi, "\n").replace(/[(（]?(?:手机)?同号[)）]?/g, "\n");
    // подпись посреди строки начинает новую: «…有限公司 地址：… 联系人：…»
    body = body.replace(/(有限公司|责任公司)(?=(?:详细)?地址|厂址|联系人|主营)/g, "$1\n").replace(/\s*((?:公司|工厂|详细)?地址|厂址|联系人|主营(?:产品|业务)?|公司名称|厂名)\s*[:：]/g, "\n$1:");
    // «李小姐» без подписи: имя убираем из строки, чтобы не прилипло к адресу
    m = /联系人\s*[:：]/.test(body) ? null : body.match(/(^|[\s,，:：])([一-鿿]{1,3}(?:先生|女士|小姐|经理|老板|总))(?=$|[\s,，。])/); if (m) { out.person = m[2]; body = body.replace(m[2], "\n"); }
    var lines = body.split(/\n+/).map(clean).filter(Boolean), rest = [];
    lines.forEach(function (l) { for (var k in LAB) { if (LAB[k].test(l)) { var v = clean(l.replace(LAB[k], "")); if (v && !out[k]) out[k] = v; return; } } rest.push(l); });

    var bits = []; rest.forEach(function (l) { if (/[一-鿿]/.test(l)) l.split(/[,，;；。\s|]+/).forEach(function (x) { x = clean(x); if (x) bits.push(x); }); });
    function marks(x) { return (x.match(PLACE) || []).length; }
    if (!out.name) { var org = bits.filter(function (x) { return ORG.test(x) && x.length >= 3 && x.length <= 40; }); org.sort(function (x, y) { return (/公司$/.test(y) ? 1 : 0) - (/公司$/.test(x) ? 1 : 0); }); if (org[0]) out.name = org[0]; }
    if (!out.name) { m = rest.join("\n").match(/[A-Z][A-Za-z0-9&.,'’\- ]{1,60}?(?:Co\.?,?\s*Ltd\.?|Limited|Factory|Industrial|Trading)/); if (m) out.name = clean(m[0]); }
    if (!out.address) {
      // адрес: самая «адресная» строка; куски через пробел собираются вместе
      var best = "", n = 1; rest.forEach(function (l) { var x = clean(l.replace(out.name || "\u0000", " ")).replace(/\s+/g, ""); if (/[一-鿿]/.test(x) && x !== out.name && !ORG.test(x) && marks(x) > n) { n = marks(x); best = x; } }); if (best) out.address = best;
    }
    if (!out.name) { var first = rest.filter(function (l) { return /[A-Za-zА-Яа-яЁё一-鿿]{2}/.test(l) && l.length <= 60 && l !== out.address && marks(l) < 2; })[0]; if (first) out.name = first; }
    if (out.name) out.name = out.name.slice(0, 120);
    // товар: сначала в названии и в строке «主营», потом во всём тексте
    [(out.product || ""), (out.name || ""), t].some(function (x) { return KINDS.some(function (k) { if (k[2].test(x)) { out.kind = k[0]; return true; } return false; }); });
    return out;
  };
})(typeof window === "undefined" ? (globalThis.ULA = globalThis.ULA || {}) : window.ULA);
