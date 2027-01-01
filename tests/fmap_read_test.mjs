// Разбор вставленного сообщения на карте фабрик (factory-map/read.js). Запуск: node tests/fmap_read_test.mjs
import assert from "assert"; import "../factory-map/read.js";
const read = globalThis.ULA.fmapRead, has = (text, want, note) => { const got = read(text); for (const k in want) assert.deepEqual(got[k], want[k], `${note}: ${k} = ${JSON.stringify(got[k])}, нужно ${JSON.stringify(want[k])}`); };
has("东莞市恒达毛织有限公司\n地址：广东省东莞市大朗镇富民路18号\n联系人：王经理\n电话：138 0013 8000（微信同号）\n主营：毛衣、针织衫", { name: "东莞市恒达毛织有限公司", address: "广东省东莞市大朗镇富民路18号", person: "王经理", phone: "13800138000", wechat: "13800138000", product: "毛衣、针织衫", kind: "cloth" }, "визитка с подписями");
has("广州美衣服饰有限公司 广州市海珠区新港西路135号 李小姐 13911112222", { name: "广州美衣服饰有限公司", address: "广州市海珠区新港西路135号", person: "李小姐", phone: "13911112222", kind: "cloth" }, "всё одной строкой");
has("泉州顺达鞋业有限公司地址：福建省泉州市晋江市陈埭镇 微信：shunda_shoes88", { name: "泉州顺达鞋业有限公司", address: "福建省泉州市晋江市陈埭镇", wechat: "shunda_shoes88", kind: "shoes" }, "подпись посреди строки");
has("Dongguan Hengda Knitting Co., Ltd\nAddress: No. 18 Fumin Road, Dalang, Dongguan\nTel: +86 138-0013-8000\nhttps://hengda.en.alibaba.com/", { name: "Dongguan Hengda Knitting Co., Ltd", address: "No. 18 Fumin Road, Dalang, Dongguan", phone: "13800138000", url: "https://hengda.en.alibaba.com/", kind: "cloth" }, "английская");
has("Фабрика: Мир мебели\nАдрес: Фошань, Лэцун\nТелефон: 0757-28881234\nДелает: диваны и кровати", { name: "Мир мебели", address: "Фошань, Лэцун", phone: "0757-28881234", product: "диваны и кровати", kind: "furn" }, "по-русски");
has("义乌市玩具厂 https://uri.amap.com/marker?position=120.0751,29.3069&name=x", { name: "义乌市玩具厂", lat: 29.3069, lng: 120.0751, kind: "toys" }, "ссылка с точкой");
has("Цена 12.500, 13.800 юаней", { lat: undefined, lng: undefined }, "цена — не координаты");
has("Обувная у вокзала", { name: "Обувная у вокзала", phone: undefined, kind: "shoes" }, "только название");
assert.deepEqual(read("   "), {}); assert.deepEqual(read(null), {});
console.log("✅ Разбор сообщения для карты фабрик: 10 проверок");
