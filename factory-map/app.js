// «Карта фабрик» — раздел внутри ULA Factory. Запускает js/fmap.js: root — корень раздела (Shadow DOM), REMOTE — база
// (factory-map/remote.js), O — { base, v, geo3d, scene(el,o) }. Возвращает, что нужно приложению: «назад», «раздел показали».
window.ULA.fmapApp=function(root,REMOTE,O){
const U=window.ULA;

/* ---------- Утилиты ---------- */
const $=s=>root.querySelector(s),$$=s=>[...root.querySelectorAll(s)],box=$('.fm');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>{const v=String(u||'').trim();return /^https?:\/\//i.test(v)?v:''};
const today=()=>new Date().toISOString().slice(0,10);
const reduceMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone=()=>matchMedia('(max-width:800px)').matches;
// Администратор ведёт исследование районов, задачи и новости. У байера только своя карта фабрик — без этих разделов.
const isAdmin=()=>REMOTE.mode==='admin';
const T=(k,v)=>window.t(k,v);
// Имя города, района или провинции на языке приложения; китайское всегда рядом мелким — показать водителю.
const lang=()=>typeof getLang==='function'?getLang():'ru';
const nm=x=>!x?'':lang()==='ru'?x.ru||x.en||x.cn:lang()==='zh'?shortCn(x.cn):x.en||x.ru;
const cnOf=x=>!x||lang()==='zh'?'':shortCn(x.cn);
const ic=id=>`<svg class="icon"><use href="#i-${id}"/></svg>`;
const chevron='<svg class="icon chevron"><use href="#i-next"/></svg>';

function toast(text){
  const el=$('#toast');
  el.textContent=text;
  el.style.display='block';
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>{el.style.display='none'},2600);
}

/* ---------- Справочники ---------- */
// Подсказки «что здесь производят» — только в карте администратора. Байер видит прежнюю карту без них.
// Районы Хумэнь, Далан, Хоуцзе, Чанъань, Далиншань, Шипай и Суншаньху у администратора свои, в базе карты.
const ADMIN_HINTS={
  areas:{dongguan:{'石碣':['Электроника'],'横沥':['Пресс-формы и CNC'],'桥头':['Упаковка'],'常平':['Логистика, ж/д вокзал'],'樟木头':['Пластик и сырьё'],
    '清溪':['Электроника'],'沙田':['Порт и логистика'],'麻涌':['Бумага','Зерно и масла'],'中堂':['Бумага'],'茶山':['Игрушки'],'南城':['Деловой центр'],'东城':['Центр города'],'莞城':['Старый центр']}},
  cities:{guangzhou:['Одежда','Кожгалантерея','Косметика'],shenzhen:['Электроника','Гаджеты'],dongguan:['Одежда и свитера','Мебель','Электроника'],
    foshan:['Мебель','Бытовая техника','Керамика'],zhongshan:['Освещение','Бытовая техника'],shantou:['Игрушки'],jiangmen:['Сантехника и смесители'],
    chaozhou:['Керамика и посуда'],yiwu:['Мелкий опт: всё для дома, подарки'],ningbo:['Бытовая техника','Порт'],wenzhou:['Обувь','Электрооборудование'],
    shaoxing:['Ткани'],huzhou:['Детская одежда'],jiaxing:['Кожа и меха'],jinhua:['Инструменты и металлоизделия'],nantong:['Домашний текстиль'],
    quanzhou:['Обувь','Спортивная одежда'],putian:['Обувь'],linyi:['Оптовые рынки','Фанера']}
};
const STATUS_LABELS={not_started:'Изучение ещё не началось',collecting:'Идёт сбор данных',mapped:'Основные производства нанесены',complete:'План изучения выполнен'};
const STATUS_DOT={not_started:'gray',collecting:'yellow',mapped:'blue',complete:'green'};
const NEWS_THEMES={official:'Официальное объявление',logistics:'Логистика',exhibition:'Фабрики и выставки',work:'Моя работа'};
// Одно слово находит и русское, и китайское название: «мебель» найдёт 家具 и районы, где делают мебель.
const TERM_GROUPS=[
  ['毛衣','毛织','针织','свитер','трикотаж','кардиган','knit','sweater'],
  ['服装','制衣','одежд','плать','рубаш','костюм','clothing','garment','apparel'],
  ['家具','мебел','furniture'],
  ['鞋','обув','shoe'],
  ['玩具','潮玩','игруш','фигурк','toy'],
  ['电子','электрон','гаджет','electronic'],
  ['模具','пресс-форм','mold','mould'],
  ['五金','cnc','металл','hardware'],
  ['包装','упаков','packag'],
  ['塑胶','塑料','пластик','plastic'],
  ['灯饰','照明','освещен','светильн','lighting'],
  ['面料','布料','ткан','fabric']
];
const ACCENT='#b50919'; // красный ULA

// Ключи совпадают с shapeName в data/geo/china-adm1.geojson (Гуандун там подписан как Guangzhou Province).
const PROVINCES={
  'Anhui Province':{ru:'Аньхой',cn:'安徽',en:'Anhui'},
  'Beijing Municipality':{ru:'Пекин',cn:'北京',en:'Beijing'},
  'Chongqing Municipality':{ru:'Чунцин',cn:'重庆',en:'Chongqing'},
  'Fujian Province':{ru:'Фуцзянь',cn:'福建',en:'Fujian'},
  'Gansu Province':{ru:'Ганьсу',cn:'甘肃',en:'Gansu'},
  'Guangxi Zhuang Autonomous Region':{ru:'Гуанси',cn:'广西',en:'Guangxi'},
  'Guangzhou Province':{ru:'Гуандун',cn:'广东',en:'Guangdong'},
  'Guizhou Province':{ru:'Гуйчжоу',cn:'贵州',en:'Guizhou'},
  'Hainan Province':{ru:'Хайнань',cn:'海南',en:'Hainan'},
  'Hebei Province':{ru:'Хэбэй',cn:'河北',en:'Hebei'},
  'Heilongjiang Province':{ru:'Хэйлунцзян',cn:'黑龙江',en:'Heilongjiang'},
  'Henan Province':{ru:'Хэнань',cn:'河南',en:'Henan'},
  'Hong Kong Special Administrative Region':{ru:'Гонконг',cn:'香港',en:'Hong Kong'},
  'Hubei Province':{ru:'Хубэй',cn:'湖北',en:'Hubei'},
  'Hunan Province':{ru:'Хунань',cn:'湖南',en:'Hunan'},
  'Inner Mongolia Autonomous Region':{ru:'Внутренняя Монголия',cn:'内蒙古',en:'Inner Mongolia'},
  'Jiangsu Province':{ru:'Цзянсу',cn:'江苏',en:'Jiangsu'},
  'Jiangxi Province':{ru:'Цзянси',cn:'江西',en:'Jiangxi'},
  'Jilin Province':{ru:'Цзилинь',cn:'吉林',en:'Jilin'},
  'Liaoning Province':{ru:'Ляонин',cn:'辽宁',en:'Liaoning'},
  'Macau Special Administrative Region':{ru:'Макао',cn:'澳门',en:'Macau'},
  'Ningxia Ningxia Hui Autonomous Region':{ru:'Нинся',cn:'宁夏',en:'Ningxia'},
  'Qinghai Province':{ru:'Цинхай',cn:'青海',en:'Qinghai'},
  'Shaanxi Province':{ru:'Шэньси',cn:'陕西',en:'Shaanxi'},
  'Shandong Province':{ru:'Шаньдун',cn:'山东',en:'Shandong'},
  'Shanghai Municipality':{ru:'Шанхай',cn:'上海',en:'Shanghai'},
  'Shanxi Province':{ru:'Шаньси',cn:'山西',en:'Shanxi'},
  'Sichuan Province':{ru:'Сычуань',cn:'四川',en:'Sichuan'},
  'Taiwan Province':{ru:'Тайвань',cn:'台湾',en:'Taiwan'},
  'Tianjin Municipality':{ru:'Тяньцзинь',cn:'天津',en:'Tianjin'},
  'Tibet Autonomous Region':{ru:'Тибет',cn:'西藏',en:'Tibet'},
  'Xinjiang Uyghur Autonomous Region':{ru:'Синьцзян',cn:'新疆',en:'Xinjiang'},
  'Yunnan Province':{ru:'Юньнань',cn:'云南',en:'Yunnan'},
  'Zhejiang Province':{ru:'Чжэцзян',cn:'浙江',en:'Zhejiang'}
};

/* ---------- Состояние ---------- */
let STATE_KEY='china-map-state-v2:main'; // на сайте уточняется после загрузки: у каждого человека своя карта
const STACK_LIMIT=40;

let db,map,provinceLayer,pinLayer,baseLayer;
let cities=[];                    // Города базы + справочник data/china-cities.json
let allAreas=[];                  // Районы базы + справочник data/china-districts.json
const provinceLayers={};
let pins=[];
let nav={level:'china'};          // Единственный источник правды о том, где находится пользователь
let stack=[];                     // История для «Назад»: {nav, view}
let sheetOpen=!isPhone();          // на телефоне сначала карта и лента городов
let searchQuery='';
let searchOrigin=null;            // Вид карты до начала поиска
let searchFitTimer=null;
let pickHandler=null;             // Режим «Поставить точку» для фабрики
let transient=null;               // Временная панель: результаты «рядом», «в области»
let filters={product:'',status:'',visits:false};
let moving=false;
let pendingMove=null;
let pickingPoint=false;
let workPoint=null,workPointLayer=null;
let importRows=[],importedNews=[];
let lastMapWidth=0;

/* ---------- Данные ---------- */
const areaById=id=>allAreas.find(a=>a.id===id);
const cityById=id=>cities.find(c=>c.id===id);
const factoryById=id=>db.factories.find(f=>f.id===id);
const areaCityId=a=>a.city||db.cities[0]?.id||null;
const provinceKeyByRu=ru=>Object.keys(PROVINCES).find(k=>PROVINCES[k].ru===ru)||null;
const citiesOf=key=>cities.filter(c=>provinceKeyByRu(c.province)===key);
const areasOf=cityId=>allAreas.filter(a=>areaCityId(a)===cityId);
const hasStudiedAreas=cityId=>areasOf(cityId).some(a=>!a.ref);
const shortCn=s=>String(s||'').replace(/(镇|市|省)$/,'');
// Короткое имя для метки: без города, района и общих слов, чтобы на карте читалось отличие фабрик.
function shortName(s){
  const full=String(s||'').replace(/,?\s*(Co\.?,?\s*Ltd\.?|有限公司)\s*$/i,'').trim();
  if(/[一-鿿]/.test(full)){
    let cn=full.replace(/[（(].*?[)）]/g,'').replace(/^[一-鿿]{2,3}市/,'');
    const town=allAreas.map(a=>String(a.cn||'').replace(/(街道|镇|区|县|市)$/,'')).find(t=>t.length>=2&&cn.startsWith(t)&&cn.length>t.length+2);
    if(town)cn=cn.slice(town.length);
    return cn.length>12?cn.slice(0,11)+'…':cn;
  }
  const places=new Set([...cities.map(c=>(c.en||'').toLowerCase()),...allAreas.map(a=>(a.en||a.id).toLowerCase())]);
  const words=full.split(/\s+/);
  while(words.length>1&&places.has(words[0].toLowerCase()))words.shift();
  const v=words.join(' ').replace(/\s+(High-End\s+)?(Apparel|Clothing|Garments?|Knitted|Knitwear|Knitting|Factory|Trading)\b.*$/i,'').trim()||full;
  return v.length>18?v.slice(0,17)+'…':v;
}
const visitFor=id=>db.visits.find(v=>v.factoryId===id&&v.status!=='removed');

// Точка на карте только при реальных координатах в пределах Китая. Район не подменяет координаты фабрики.
function coordsOf(f){
  if(f.lat==null||f.lat===''||f.lng==null||f.lng==='')return null;
  const lat=+f.lat,lng=+f.lng;
  return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=15&&lat<=54&&lng>=73&&lng<=136?[lat,lng]:null;
}

const provinceFromText=text=>Object.keys(PROVINCES).find(k=>text.includes(PROVINCES[k].cn)||new RegExp(`\\b${PROVINCES[k].en}\\b`,'i').test(text))||null;

// Город определяется по адресу только при однозначном совпадении (есть две Сучжоу и две Тайчжоу).
const cityMemo=new Map();
function cityFromAddress(text){
  if(!text)return null;
  if(cityMemo.has(text))return cityMemo.get(text);
  const province=provinceFromText(text);
  const found=cities.filter(c=>(!province||provinceKeyByRu(c.province)===province)&&(text.includes(shortCn(c.cn))||(c.en&&new RegExp(`\\b${c.en}\\b`,'i').test(text))));
  const id=found.length===1?found[0].id:null;
  cityMemo.set(text,id);
  return id;
}

// Район определяется по адресу так же осторожно: только одно совпадение внутри города фабрики.
// Название улицы вроде Nanshan Road районом не считается.
const areaMemo=new Map();
function areaFromAddress(text,cityId){
  const key=`${cityId}|${text}`;
  if(areaMemo.has(key))return areaMemo.get(key);
  const found=areasOf(cityId).filter(a=>{
    const cn=shortCn(a.cn),en=a.en||(a.ref?'':a.id);
    return new RegExp(`${cn}(区|县|镇|市|街道)`).test(text)||(cn.length>=3&&text.includes(cn))||(en&&new RegExp(`\\b${en}\\b(?!\\s+(Road|Rd|Street|St|Avenue|Ave|Lu)\\b)`,'i').test(text));
  });
  const id=found.length===1?found[0].id:null;
  areaMemo.set(key,id);
  return id;
}

function factoryAreaId(f){
  if(areaById(f.area))return f.area;
  const city=cityById(f.city)?f.city:cityFromAddress(f.address_cn);
  return city&&f.address_cn?areaFromAddress(f.address_cn,city):null;
}

const areaOfFactory=f=>areaById(factoryAreaId(f));

// Город: из района, иначе выбранный в карточке, иначе по адресу.
function factoryCityId(f){
  const area=areaById(f.area);
  if(area)return areaCityId(area);
  return cityById(f.city)?f.city:cityFromAddress(f.address_cn);
}

const factoriesOfCity=id=>db.factories.filter(f=>factoryCityId(f)===id);

function factoryProvince(f){
  const city=cityById(factoryCityId(f));
  if(city)return provinceKeyByRu(city.province);
  return provinceFromText(f.address_cn||'');
}

function cityCenter(c){
  if(c.lat!=null)return[c.lat,c.lng];
  return L.latLngBounds(areasOf(c.id).map(a=>[a.lat,a.lng])).getCenter();
}

async function loadCities(){
  cities=[...db.cities];
  try{
    const ref=await REF.cities;
    const seen=new Set();
    const list=Object.entries(ref).flatMap(([province,rows])=>rows.map(([cn,ru,en,lat,lng,industries])=>{
      let id=en.toLowerCase().replace(/[^a-z]/g,'');
      if(seen.has(id))id+=`-${PROVINCES[provinceKeyByRu(province)].en.toLowerCase().replace(/[^a-z]/g,'')}`;
      seen.add(id);
      return{id,ru,cn,en,lat,lng,province,...(industries?{industries}:{})};
    }));
    // Запись из базы главнее справочника, справочник только дополняет её центром города.
    cities=[...list.map(c=>({...c,...db.cities.find(x=>x.id===c.id)})),...db.cities.filter(x=>!list.some(c=>c.id===x.id))];
  }catch(e){console.warn('Справочник городов не загружен',e)}
}

// Объекты районов из базы не копируются: изменения их статуса по-прежнему попадают в базу.
async function loadAreas(){
  allAreas=[...db.areas];
  try{
    const ref=await REF.districts;
    Object.entries(ref).forEach(([city,rows])=>rows.forEach(([cn,ru,en,lat,lng,industries])=>{
      if(!cityById(city)||areasOf(city).some(a=>shortCn(a.cn)===cn))return;
      allAreas.push({id:`${city}-${en.toLowerCase()}`,ru,cn,en,lat,lng,city,ref:true,industries:industries||[]});
    }));
  }catch(e){console.warn('Справочник районов не загружен',e)}
  if(!isAdmin())return;
  allAreas.forEach(a=>{const hint=a.ref&&ADMIN_HINTS.areas[a.city]?.[shortCn(a.cn)];if(hint)a.industries=hint});
  cities.forEach(c=>{if(ADMIN_HINTS.cities[c.id]&&!c.industries?.length)c.industries=ADMIN_HINTS.cities[c.id]});
}

function statusInfo(status){
  if(status==='посещена лично')return{label:T('fm_st_been'),cls:'green'};
  if(status==='производство подтверждено источниками')return{label:T('fm_st_ok'),cls:'blue'};
  return{label:T('fm_st_new'),cls:'orange'};
}

function productTerms(q){
  const key=(FINDS.find(x=>findName(x[0])===q)?.[1]||q).toLowerCase().trim();
  if(!key)return[];
  const group=(isAdmin()?TERM_GROUPS:TERM_GROUPS.slice(0,1)).find(g=>g.some(t=>key.includes(t)||(key.length>=2&&t.startsWith(key))));
  return group?[...new Set([key,...group])]:[key];
}

function listMatch(f){
  const terms=productTerms(filters.product);
  const text=Object.values(f).join(' ').toLowerCase();
  return(!terms.length||terms.some(t=>text.includes(t)))&&(!filters.status||f.status===filters.status)&&(!filters.visits||!!visitFor(f.id));
}

function counts(areaId){
  const list=db.factories.filter(f=>factoryAreaId(f)===areaId);
  return{found:list.length,verified:list.filter(f=>f.status!=='кандидат').length,planned:list.filter(f=>visitFor(f.id)?.status==='planned').length};
}

/* ---------- База ---------- */
// Справочники и границы — с версией сайта (их хранит sw.js) и запрашиваются сразу, параллельно с базой.
function refJSON(path){
  const p=fetch(`${O.base}${path}?v=${O.v}`).then(r=>{if(!r.ok)throw Error(`${path}: ${r.status}`);return r.json()});
  p.catch(()=>{}); // ошибку покажет тот, кто дождётся ответа
  return p;
}
const REF={cities:refJSON('data/china-cities.json'),districts:refJSON('data/china-districts.json'),geo:refJSON('data/china-adm1.json')};

async function api(method='GET',body){
  return REMOTE.request(method,body);
}

async function save(note){
  db.logs.unshift({date:today(),text:note});
  try{
    await api('PUT',db);
    toast(T('fm_saved'));
    return true;
  }catch(e){
    db.logs.shift();
    toast(T('fm_not_saved')+': '+e.message);
    return false;
  }
}

/* ---------- Навигация ---------- */
const toChina=()=>({level:'china'});
const toProvince=key=>({level:'province',province:key});
const toCity=id=>({level:'city',province:provinceKeyByRu(cityById(id).province),city:id});
function toArea(id){
  const cityId=areaCityId(areaById(id)),city=cityById(cityId);
  return{level:'area',province:city?provinceKeyByRu(city.province):null,city:cityId,area:id};
}
function toFactory(id){
  const f=factoryById(id);
  const areaId=factoryAreaId(f);
  return areaId?{...toArea(areaId),level:'factory',factory:id}:{level:'factory',province:factoryProvince(f),city:factoryCityId(f),area:null,factory:id};
}

function rebuildNav(n){
  if(n?.level==='factory'&&factoryById(n.factory))return toFactory(n.factory);
  if(n?.level==='area'&&areaById(n.area))return toArea(n.area);
  if(n?.level==='city'&&cityById(n.city))return toCity(n.city);
  if(n?.level==='province'&&PROVINCES[n.province])return toProvince(n.province);
  return toChina();
}

const sameNav=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validView=v=>v&&Number.isFinite(v.lat)&&Number.isFinite(v.lng)&&Number.isFinite(v.zoom)?v:null;

function currentView(){
  if(!map||moving)return null;
  const c=map.getCenter();
  return validView({lat:c.lat,lng:c.lng,zoom:map.getZoom()});
}

function clearOverlayPanels(){
  searchQuery='';
  $('#globalSearch').value='';
  searchOrigin=null;
  transient=null;
}

// На телефоне Китай выбирают по карте и ленте городов: шторка там только по кнопке «Списком».
const sheetFor=n=>n.level!=='china'||!isPhone();
function navigate(next,{record=true}={}){
  const origin=searchOrigin,dive=shown3&&!flying&&next.level!=='china'?target3d(next):null;
  if(dive)flying=true;
  flat=false;
  cancelPicking();
  clearOverlayPanels();
  sheetOpen=sheetFor(next);
  if(!sameNav(next,nav)){
    if(record){
      stack.push({nav,view:origin||currentView()});
      if(stack.length>STACK_LIMIT)stack.shift();
    }
    nav=next;
  }
  renderNav();
  // Пока карта летит к новому месту, старый вид сохранять нельзя: перезагрузка показала бы не то место.
  moveForNav(dive?false:undefined);
  if(dive)S3.fly(dive,()=>{flying=false;if(want3d())S3.home();renderLayers()});
  persist.view=null;
  persist();
}

// Кнопка над картой ведёт на шаг выше: фабрика → город → весь Китай. «Назад» телефона идёт по истории.
function parentOf(n){
  if(n.level==='factory'&&n.city||n.level==='area')return{to:toCity(n.city),label:nm(cityById(n.city))};
  return{to:toChina(),label:T('fm_china')};
}
function goUp(){
  if(pickHandler||searchQuery||transient)return goBack();
  const up=parentOf(nav).to;
  if(stack.length&&sameNav(stack[stack.length-1].nav,up))stack.pop();
  navigate(up,{record:false});
}

function goBack(){
  if(cancelPicking()){
    renderNav();
    return;
  }
  if(searchQuery||transient){
    const origin=searchOrigin,route=transient?.route;
    clearOverlayPanels();
    flat=false;
    sheetOpen=sheetFor(nav);
    renderNav();
    if(route)moveForNav();
    else if(origin)flyToView(origin);
    return;
  }
  const previous=stack.pop();
  if(!previous)return;
  nav=previous.nav;
  sheetOpen=sheetFor(nav);
  renderNav();
  if(previous.view)flyToView(previous.view);
  else moveForNav();
  persist.view=previous.view;
  persist();
}

function persist(){
  if(!map)return;
  const view=currentView();
  if(view&&!searchQuery)persist.view=view;
  try{
    localStorage.setItem(STATE_KEY,JSON.stringify({v:2,nav,view:persist.view||null,stack,sheetOpen,filters}));
  }catch{}
}

function restoreState(){
  let saved=null;
  try{saved=JSON.parse(localStorage.getItem(STATE_KEY)||'null')}catch{}
  if(!saved||saved.v!==2)return null;
  nav=rebuildNav(saved.nav);
  stack=(Array.isArray(saved.stack)?saved.stack:[]).slice(-STACK_LIMIT).map(e=>({nav:rebuildNav(e.nav),view:validView(e.view)}));
  sheetOpen=sheetFor(nav);
  filters={...filters,...saved.filters,product:''};
  persist.view=validView(saved.view);
  return persist.view;
}

/* ---------- Движение карты ---------- */
// Какая часть карты закрыта панелями: выбранное место должно оказаться в открытой части.
function insets(){
  const size=map.getSize();
  const top=chromeBottom()+10;
  if(isPhone()){
    // Шторка на телефоне начинается от нижнего края, плавающее меню лежит поверх неё.
    const menuHeight=88;
    const covered=railOn()?$('#rail').offsetHeight:sheetOpen?$('#sheet').offsetHeight:76+menuHeight;
    return{top,left:0,right:0,bottom:Math.min(covered+10,Math.max(0,size.y-top-120))};
  }
  return{top,left:16,right:$('#sheet').offsetWidth+32,bottom:30};
}

function whenMapReady(run){
  const size=map.getSize();
  if(!size.x||!size.y){pendingMove=run;return}
  if(map._animatingZoom){map.once('zoomend',()=>whenMapReady(run));return}
  map.stop();
  run();
}

const animateOption=()=>!reduceMotion()&&!document.hidden;

function flyToView(view){
  whenMapReady(()=>map.flyTo([view.lat,view.lng],view.zoom,{animate:animateOption(),duration:.45}));
}

function focusPoint(latlng,zoom,animate=animateOption()){
  whenMapReady(()=>{
    const i=insets();
    const offset=L.point((i.right-i.left)/2,(i.bottom-i.top)/2);
    const center=map.unproject(map.project(latlng,zoom).add(offset),zoom);
    map.flyTo(center,zoom,{animate,duration:.5});
  });
}

function focusBounds(bounds,maxZoom,animate=animateOption()){
  whenMapReady(()=>{
    const i=insets();
    map.flyToBounds(bounds,{animate,duration:.5,maxZoom,paddingTopLeft:[i.left+24,i.top+16],paddingBottomRight:[i.right+24,i.bottom+16]});
  });
}

function moveForNav(animate=animateOption()){
  const province=nav.province&&provinceLayers[nav.province]?.getBounds();
  if(nav.level==='china')return focusBounds(L.latLngBounds(zonePoints()).pad(.1),undefined,animate);
  if(nav.level==='province')return focusBounds(province,undefined,animate);
  if(nav.level==='city'){
    const points=[...areasOf(nav.city).map(a=>[a.lat,a.lng]),...factoriesOfCity(nav.city).map(coordsOf).filter(Boolean)];
    if(points.length>1)return focusBounds(L.latLngBounds(points).pad(.12),11.5,animate);
    return focusPoint(points[0]||cityCenter(cityById(nav.city)),10.75,animate);
  }
  if(nav.level==='area'){
    const a=areaById(nav.area);
    return focusPoint([a.lat,a.lng],13,animate);
  }
  const c=coordsOf(factoryById(nav.factory));
  if(c)return focusPoint(c,16,animate);
  if(nav.area){
    const a=areaById(nav.area);
    return focusPoint([a.lat,a.lng],13,animate);
  }
  if(nav.city)return focusPoint(cityCenter(cityById(nav.city)),10.75,animate);
  if(province)focusBounds(province,undefined,animate);
}

function focusLatLng(){
  if(nav.level==='factory'){
    const c=coordsOf(factoryById(nav.factory));
    if(c)return c;
  }
  if(nav.area){
    const a=areaById(nav.area);
    return[a.lat,a.lng];
  }
  if(nav.level==='factory'&&nav.city)return cityCenter(cityById(nav.city));
  return null;
}

function keepFocusVisible(animate=animateOption()){
  const latlng=focusLatLng();
  if(!latlng||moving)return;
  const p=map.latLngToContainerPoint(latlng),s=map.getSize(),i=insets(),m=44;
  let dx=0,dy=0;
  if(p.x<i.left+m)dx=p.x-(i.left+m);else if(p.x>s.x-i.right-m)dx=p.x-(s.x-i.right-m);
  if(p.y<i.top+m)dy=p.y-(i.top+m);else if(p.y>s.y-i.bottom-m)dy=p.y-(s.y-i.bottom-m);
  if(dx||dy)map.panBy([dx,dy],{animate});
}

function onMapResize(){
  if(!map)return;
  map.invalidateSize({animate:false});
  syncChromeHeight();
  const size=map.getSize();
  if(pendingMove&&size.x&&size.y){
    const run=pendingMove;
    pendingMove=null;
    run();
  }else if(lastMapWidth&&Math.abs(size.x-lastMapWidth)>40){
    keepFocusVisible(false);
  }
  lastMapWidth=size.x;
  declutterPins();
}

/* ---------- Объёмный Китай (scene.js) ----------
   Пока выбран весь Китай (или идёт поиск по нему), вместо плоской карты стоит 3D: провинции с рельефом и столбики —
   ваши фабрики (красные, с домиком) или города, где это производят (золотые). Нажали — камера ныряет, открываются улицы. */
let S3=null,flat=false,shown3=false,flying=false,only2d=false,looked='';
try{only2d=localStorage.getItem('ula_fmap_2d')==='1'}catch{}
const want3d=()=>!!S3&&!flat&&!only2d&&!pickingPoint&&!transient&&nav.level==='china';

// Главные торговые города: их видно на карте, даже если своих фабрик там ещё нет.
const HUBS=['guangzhou','yiwu','shenzhen','dongguan','foshan','quanzhou','ningbo','shantou','zhongshan','wenzhou','hangzhou','shanghai','suzhou','putian','shaoxing','xiamen','qingdao','linyi'];
const isHub=c=>!!c.industries?.length||HUBS.includes(c.id);
const llOf=c=>{const p=cityCenter(c);return p.lat!=null?[p.lat,p.lng]:p};
// Куда смотрит карта страны: главные города юга и востока и все города, где есть ваши фабрики.
function zonePoints(){
  const ids=new Set(db?db.factories.map(factoryCityId).filter(Boolean):[]);
  const pts=cities.filter(c=>ids.has(c.id)||(HUBS.includes(c.id)&&c.lat<32)).map(llOf);
  return pts.length?pts:[[22.5,113],[31.3,121.5]];
}
function sceneData(){
  const on={},cols=[],byCity=new Map(),byProv=new Map();
  const add=(map,key,n)=>map.set(key,(map.get(key)||0)+n);
  let list=db.factories.filter(listMatch);
  if(searchQuery){
    const hits=searchHits();
    list=hits.factories;
    hits.cities.forEach(c=>add(byCity,c.id,0));
    hits.areas.forEach(a=>{const id=areaCityId(a);if(cityById(id))add(byCity,id,0)});
  }else if(!filters.status&&!filters.visits)cities.forEach(c=>{if(isHub(c)||hasStudiedAreas(c.id))add(byCity,c.id,0)});
  list.forEach(f=>{const id=factoryCityId(f),key=factoryProvince(f);if(id)add(byCity,id,1);else if(key)add(byProv,key,1)});
  const most=Math.max(1,...byCity.values(),...byProv.values());
  byCity.forEach((n,id)=>{
    const c=cityById(id),key=provinceKeyByRu(c.province);
    if(n||searchQuery)on[key]=1;
    cols.push({id,kind:'city',ll:cityCenter(c).lat!=null?[cityCenter(c).lat,cityCenter(c).lng]:cityCenter(c),n,size:n?.35+.65*n/most:.12,title:nm(c),sub:'',prov:key});
  });
  byProv.forEach((n,key)=>{on[key]=1;cols.push({id:key,kind:'province',ll:provinceAnchor(key),n,size:.35+.65*n/most,title:nm(PROVINCES[key]),sub:'',prov:key})});
  const rank=c=>{const i=HUBS.indexOf(c.id);return i<0?99:i};
  cols.sort((a,b)=>b.n-a.n||rank(a)-rank(b));
  return{on,cols:cols.slice(0,40)};
}
function sync3d(){
  const w=want3d();
  if(w){
    const d=sceneData();
    S3.set(d);
    // искали товар — камера подходит к найденным городам; поиск закрыли — снова все города
    const look=searchQuery?d.cols.map(c=>c.id).join():'';
    if(!flying&&look!==looked){looked=look;if(look)S3.focus(d.cols.map(c=>c.ll));else S3.home()}
  }
  if(flying||w===shown3)return;
  shown3=w;
  $('#scene3d').classList.toggle('off',!w);
  $('#mapScreen').classList.toggle('is3d',w);
  if(w&&!looked)S3.home();
  S3?.show(w);
  if(!w)declutterPins();
}
function target3d(n){
  if(n.level==='factory'){const c=coordsOf(factoryById(n.factory));if(c)return c}
  if(n.area)return[areaById(n.area).lat,areaById(n.area).lng];
  if(n.city){const c=cityCenter(cityById(n.city));return c.lat!=null?[c.lat,c.lng]:c}
  return n.province?provinceAnchor(n.province):null;
}
function start3d(){
  S3=O.scene($('#scene3d'),{
    geo:O.geo3d,names:Object.fromEntries(Object.entries(PROVINCES).map(([k,p])=>[k,nm(p)])),
    pick:(kind,id)=>{if(flying)return;kind==='city'?actions.city(id):actions.province(id)},
    tools(){const a=$('#tools').getBoundingClientRect(),b=$('#scene3d').getBoundingClientRect();return[a.left-b.left-4,a.right-b.left+4,a.top-b.top-4,a.bottom-b.top+4]},
    right:()=>isPhone()?0:$('#sheet').offsetWidth+16,
    bottom:()=>isPhone()?34:24,
    zone:()=>cities.length?zonePoints():[[22.5,113],[31.3,121.5]],
    lost:()=>{S3=null;shown3=false;flying=false;$('#scene3d').classList.add('off');$('#mapScreen').classList.remove('is3d');if(map)renderNav()}
  });
  if(!S3)return;
  S3.top(isPhone()?118:72);
  S3.home();
  if(!only2d){shown3=true;$('#scene3d').classList.remove('off');$('#mapScreen').classList.add('is3d')}
}
$('#mapDim').onchange=e=>{
  only2d=!e.target.checked;flat=false;
  try{localStorage.setItem('ula_fmap_2d',only2d?'1':'0')}catch{}
  renderNav();
  if(only2d)moveForNav(false);
};
const zoomBy=k=>()=>{if(shown3)S3.zoom(k>0?.72:1.4);else map&&map.setZoom(map.getZoom()+k)};
$('#zoomIn').onclick=zoomBy(1);
$('#zoomOut').onclick=zoomBy(-1);

/* ---------- Карта и метки ---------- */
function provinceHasData(key){
  return db.cities.some(c=>provinceKeyByRu(c.province)===key)||db.factories.some(f=>factoryProvince(f)===key);
}

// Подложка с улицами нужна только при приближении: на уровне страны хватает контуров провинций.
let streetsIn=false;
const foundText=(c,f)=>f?T('fm_found',{c,f}):`${T('fm_cities')}: ${c}`;
const showsStreets=()=>!shown3&&(nav.level!=='china'||!!searchQuery||flat);

function syncBaseLayer(){
  if(showsStreets())baseLayer.addTo(map);
  else baseLayer.remove();
}

function provinceStyle(key){
  const selected=nav.province===key,dark=root.host.hasAttribute('dark');
  // в городе границы провинций только мешают читать улицы
  // улицы ещё не пришли (медленный интернет) — вместо пустоты видна земля
  if(showsStreets()&&!streetsIn)return{className:'province',color:dark?'#4a4341':'#ffffff',weight:1,opacity:1,fillColor:dark?'#2b2624':'#f8e9df',fillOpacity:1};
  if(showsStreets()&&nav.level!=='province')return{className:'province',opacity:0,fillOpacity:0,weight:0};
  if(selected&&!searchQuery)return{className:'province',color:ACCENT,weight:2,opacity:1,fillColor:ACCENT,fillOpacity:nav.level==='province'?.07:.02};
  if(showsStreets())return{className:'province',color:dark?'#4a4341':'#ffffff',weight:1,opacity:.9,fillColor:dark?'#1b1918':'#eceef2',fillOpacity:.5};
  return{className:'province',color:dark?'#171514':'#ffffff',weight:1.2,opacity:1,fillColor:provinceHasData(key)?(dark?'#6b3a38':'#ffcdbb'):(dark?'#383332':'#dcdfe5'),fillOpacity:1};
}

const provincesClickable=()=>nav.level==='china'||nav.level==='province';

async function initMap(){
  await O.streets;
  map=L.map($('#leafletMap'),{tapHold:false,zoomControl:false,attributionControl:false,zoomSnap:.25,minZoom:2.5,maxZoom:18}).setView([35,104],4);
  L.control.attribution({position:'topleft',prefix:false}).addTo(map);
  baseLayer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'});
  baseLayer.on('tileload',()=>{if(streetsIn)return;streetsIn=true;provinceLayer?.setStyle(f=>provinceStyle(f.properties.shapeName));});
  const geo=await REF.geo;
  provinceLayer=L.geoJSON(geo,{
    style:f=>provinceStyle(f.properties.shapeName),
    onEachFeature:(feature,layer)=>{
      const key=feature.properties.shapeName,p=PROVINCES[key]||{ru:key,cn:''};
      provinceLayers[key]=layer;
      layer.bindTooltip(`${p.ru} · ${p.cn}`,{sticky:true});
      layer.on({
        mouseover:()=>{if(provincesClickable()&&nav.province!==key)layer.setStyle({fillColor:'#ffb49b',fillOpacity:showsStreets()?.45:1})},
        mouseout:()=>layer.setStyle(provinceStyle(key)),
        click:()=>{
          if(pickingPoint||!provincesClickable())return;
          navigate(toProvince(key));
        }
      });
    }
  }).addTo(map);
  pinLayer=L.layerGroup().addTo(map);
  placeLayer=L.layerGroup().addTo(map);
  map.on('contextmenu',e=>{if(Date.now()-longPressAt>1000)openAddPopup(e.latlng)});
  watchLongPress();
  map.on('movestart',()=>{moving=true});
  map.on('moveend',()=>{moving=false;persist();declutterPins()});
  map.on('zoomend',()=>{declutterPins();renderPlacePins()});
  new ResizeObserver(onMapResize).observe($('#leafletMap'));
  lastMapWidth=map.getSize().x;
}

function addPin(latlng,{title,sub,count,selected,dot,kind='',label,minor=false,noDot=false,start=null,align=0,noLeader=false},onClick){
  const html=`<i class="pin-leader"></i><i class="pin-point"></i><div class="pin ${kind} ${selected?'selected':''}">${dot?`<i class="status-dot ${dot}"></i>`:''}<span class="pin-text"><b>${esc(title)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span>${count!=null?`<em>${esc(count)}</em>`:''}</div>`;
  const rootClass=`pin-root${minor?' minor':''}${noDot?' no-dot':''}`;
  const marker=L.marker(latlng,{icon:L.divIcon({className:rootClass,html,iconSize:[0,0]}),title:label||title,zIndexOffset:selected?2000:minor?-1000:0}).addTo(pinLayer);
  marker.on('click',onClick);
  const root=marker.getElement();
  root.setAttribute('aria-label',label||title);
  pins.push({latlng:L.latLng(latlng),el:root.querySelector('.pin'),leader:root.querySelector('.pin-leader'),selected:!!selected,minor,noDot,start,align,noLeader});
}

// Центр самой большой части провинции: острова не смещают подпись.
const anchorMemo={};
function provinceAnchor(key){
  if(anchorMemo[key])return anchorMemo[key];
  let best=null,bestArea=0;
  const walk=x=>{
    if(!Array.isArray(x[0])){
      let area=0,cx=0,cy=0;
      x.forEach((p,i)=>{
        const q=x[(i+1)%x.length],cross=p.lng*q.lat-q.lng*p.lat;
        area+=cross;cx+=(p.lng+q.lng)*cross;cy+=(p.lat+q.lat)*cross;
      });
      if(Math.abs(area)>bestArea){bestArea=Math.abs(area);best=[cy/(3*area),cx/(3*area)]}
      return;
    }
    x.forEach(walk);
  };
  walk(provinceLayers[key].getLatLngs());
  return anchorMemo[key]=best||provinceLayers[key].getBounds().getCenter();
}

function renderChinaPins(){
  sceneData().cols.forEach(c=>{
    const go=()=>navigate(c.kind==='city'?toCity(c.id):toProvince(c.id));
    if(c.n)addPin(c.ll,{title:c.title,sub:cnOf(c.kind==='city'?cityById(c.id):PROVINCES[c.id]),count:c.n,selected:marked===c.id,label:`${c.title}: ${c.n}`},go);
    else addPin(c.ll,{title:c.title,kind:'place-label',minor:true,label:c.title},go);
  });
}

function renderProvincePins(){
  citiesOf(nav.province).forEach(c=>{
    const all=factoriesOfCity(c.id);
    if(!all.length&&!hasStudiedAreas(c.id)){
      addPin(cityCenter(c),{title:nm(c),kind:'place-label',minor:true,label:`${nm(c)} ${cnOf(c)}`},()=>navigate(toCity(c.id)));
      return;
    }
    const count=all.filter(listMatch).length;
    addPin(cityCenter(c),{title:nm(c),sub:cnOf(c),count,label:`${nm(c)}: ${count}`},()=>navigate(toCity(c.id)));
  });
}

const CHIP_ROW=52;

// Фабрики без точного адреса стоят ровными колонками рядом с районом. Что не помещается, остаётся в списке.
function addApproxChips(anchor,list){
  const size=map.getSize(),area=insets();
  const rows=Math.max(3,Math.floor((size.y-area.top-area.bottom-16)/CHIP_ROW));
  const twoColumns=size.x-area.left-area.right>=560;
  const capacity=twoColumns?rows*2:rows-1;
  const overflow=list.length>capacity;
  const shown=overflow?[...list].sort((a,b)=>(b.id===nav.factory)-(a.id===nav.factory)).slice(0,capacity-1):list;
  const total=shown.length+(overflow?1:0),above=Math.floor(total/2);
  const slot=i=>{
    if(!twoColumns)return{start:[0,(i<above?i-above:i-above+1)*CHIP_ROW],align:0};
    const side=i%2?-1:1,inColumn=i%2?above:total-above;
    return{start:[side*92,(Math.floor(i/2)-(inColumn-1)/2)*CHIP_ROW],align:side};
  };
  shown.forEach((f,i)=>{
    addPin(anchor,{title:`≈ ${shortName(f.company_cn)}`,kind:'factory-pin approx',selected:nav.factory===f.id,noDot:true,noLeader:true,...slot(i),label:`${f.company_cn}. ${T('fm_approx')}`},()=>navigate(toFactory(f.id)));
  });
  if(overflow){
    const rest=list.length-shown.length;
    addPin(anchor,{title:`+${rest}`,kind:'factory-pin approx',noDot:true,noLeader:true,...slot(shown.length),label:T('fm_rest',{n:rest})},()=>setSheet(true));
  }
}

// На уровне города видны только районы. Фабрики района появляются после выбора района.
function renderCityPins(){
  const city=cityById(nav.city),scope=factoriesOfCity(nav.city).filter(f=>listMatch(f)||f.id===nav.factory);
  const areas=areasOf(nav.city),selectedFactory=nav.level==='factory'?factoryById(nav.factory):null;
  areas.forEach(a=>{
    const count=scope.filter(f=>factoryAreaId(f)===a.id).length;
    const current=nav.area===a.id;
    const noExactPoint=selectedFactory&&!coordsOf(selectedFactory)&&current;
    if(!current&&(!count||nav.area)){
      addPin([a.lat,a.lng],{title:count?`${nm(a)} · ${count}`:nm(a),kind:'place-label',minor:true,label:`${nm(a)} ${cnOf(a)}`},()=>navigate(toArea(a.id)));
      return;
    }
    addPin([a.lat,a.lng],{title:nm(a),sub:noExactPoint?T('fm_only_area'):cnOf(a),count,selected:nav.level==='area'&&nav.area===a.id,label:`${nm(a)}: ${count}`},()=>navigate(toArea(a.id)));
  });
  if(!areas.length){
    addPin(cityCenter(city),{title:nm(city),sub:cnOf(city),count:scope.length,selected:nav.level==='city',label:`${nm(city)}: ${scope.length}`},()=>navigate(toCity(city.id)));
  }
  const inView=scope.filter(f=>nav.area?factoryAreaId(f)===nav.area:!factoryAreaId(f));
  inView.filter(coordsOf).forEach(f=>{
    addPin(coordsOf(f),{title:shortName(f.company_cn),kind:'factory-pin',selected:nav.factory===f.id,label:f.company_cn},()=>navigate(toFactory(f.id)));
  });
  const groups=new Map();
  inView.filter(f=>!coordsOf(f)).forEach(f=>{
    const key=factoryAreaId(f)||'';
    groups.set(key,[...(groups.get(key)||[]),f]);
  });
  groups.forEach((list,key)=>{
    const a=areaById(key),anchor=a?[a.lat,a.lng]:cityCenter(city);
    L.circle(anchor,{radius:a?2500:9000,color:ACCENT,weight:1.5,dashArray:'4 6',fillColor:ACCENT,fillOpacity:.12,interactive:false}).addTo(pinLayer);
    addApproxChips(anchor,list);
  });
}

function searchHits(){
  const terms=productTerms(searchQuery);
  const has=text=>terms.some(t=>text.toLowerCase().includes(t));
  return{
    areas:allAreas.filter(a=>has(`${a.ru} ${a.cn} ${a.en||''} ${(a.industries||[]).join(' ')}`)),
    cities:cities.filter(c=>has(`${c.ru} ${c.cn} ${c.en||''} ${(c.industries||[]).join(' ')}`)),
    factories:db.factories.filter(f=>has(Object.values(f).join(' ')))
  };
}

// Результаты поиска видны на карте: одна метка на район, город или провинцию.
function searchBuckets(){
  const hits=searchHits(),buckets=new Map();
  const put=(key,make,n)=>{
    const b=buckets.get(key)||{...make(),count:0};
    b.count+=n;
    buckets.set(key,b);
  };
  const forArea=a=>[`a:${a.id}`,()=>({latlng:[a.lat,a.lng],title:nm(a),sub:cnOf(a),go:toArea(a.id)})];
  const forCity=c=>[`c:${c.id}`,()=>({latlng:cityCenter(c),title:nm(c),sub:cnOf(c),go:toCity(c.id)})];
  hits.areas.forEach(a=>put(...forArea(a),0));
  hits.cities.forEach(c=>put(...forCity(c),0));
  hits.factories.forEach(f=>{
    const a=areaOfFactory(f),c=cityById(factoryCityId(f)),key=factoryProvince(f);
    if(a)put(...forArea(a),1);
    else if(c)put(...forCity(c),1);
    else if(key)put(`p:${key}`,()=>({latlng:provinceAnchor(key),title:nm(PROVINCES[key]),sub:cnOf(PROVINCES[key]),go:toProvince(key)}),1);
  });
  return[...buckets.values()];
}

function renderSearchPins(){
  searchBuckets().forEach(b=>addPin(b.latlng,{title:b.title,sub:b.sub,count:b.count||null,label:`${b.title}: ${b.count}`},()=>navigate(b.go)));
}

function fitSearchResults(){
  if(!searchQuery)return;
  const points=searchBuckets().map(b=>b.latlng);
  if(shown3)return;
  if(points.length===1)focusPoint(points[0],10);
  else if(points.length)focusBounds(L.latLngBounds(points).pad(.25),11);
}

function renderLayers(){
  $('#mapScreen').classList.toggle('map-deep',!provincesClickable());
  sync3d();
  syncBaseLayer();
  Object.keys(provinceLayers).forEach(k=>provinceLayers[k].setStyle(provinceStyle(k)));
  pinLayer.clearLayers();
  pins=[];
  if(shown3&&!flying){/* метки рисует 3D */}
  else if(transient?.route)renderRoute(transient.route);
  else if(searchQuery)renderSearchPins();
  else if(nav.level==='china')renderChinaPins();
  else if(nav.level==='province')renderProvincePins();
  else if(nav.city)renderCityPins();
  else if(nav.level==='factory'){
    const c=coordsOf(factoryById(nav.factory));
    if(c)addPin(c,{title:shortName(factoryById(nav.factory).company_cn),kind:'factory-pin',selected:true},()=>{setSheet(true)});
  }
  declutterPins();
  renderPlacePins();
}

// Близкие районы (大岭山 и 松山湖) разводятся на экране, чтобы по каждому можно было попасть пальцем.
function declutterPins(){
  if(!map||!pins.length)return;
  const size=map.getSize();
  if(!size.x||!size.y)return;
  const measured=pins.map(p=>{
    const point=map.latLngToContainerPoint(p.latlng),w=p.el.offsetWidth+8,h=p.el.offsetHeight+8;
    return{pin:p,x:point.x+(p.start?.[0]||0)+p.align*w/2,y:point.y+(p.start?.[1]||0),ox:point.x,oy:point.y,w,h};
  });
  const items=measured.filter(item=>!item.pin.minor);
  // Метки на видимой части карты не должны уходить под панели.
  const area=insets(),minX=area.left+4,maxX=size.x-area.right-4,minY=area.top,maxY=size.y-area.bottom;
  const onScreen=item=>item.ox>=minX-60&&item.ox<=maxX+60&&item.oy>=minY-60&&item.oy<=maxY+60;
  const clampItem=item=>{
    const x=Math.min(Math.max(item.x,minX+item.w/2),maxX-item.w/2);
    const y=Math.min(Math.max(item.y,minY+item.h/2),maxY-item.h/2);
    const moved=Math.abs(x-item.x)>.5||Math.abs(y-item.y)>.5;
    item.x=x;
    item.y=y;
    return moved;
  };
  for(let pass=0;pass<80;pass++){
    let changed=false;
    items.filter(onScreen).forEach(item=>{if(clampItem(item))changed=true});
    for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
      const a=items[i],b=items[j];
      const dx=b.x-a.x,dy=b.y-a.y;
      const overlapX=(a.w+b.w)/2-Math.abs(dx),overlapY=(a.h+b.h)/2-Math.abs(dy);
      if(overlapX<=0||overlapY<=0)continue;
      changed=true;
      const shareA=a.pin.selected?0:b.pin.selected?1:.5,shareB=1-shareA;
      if(overlapY<overlapX){
        const sign=dy>=0?1:-1;
        a.y-=sign*overlapY*shareA;
        b.y+=sign*overlapY*shareB;
      }else{
        const sign=dx>=0?1:-1;
        a.x-=sign*overlapX*shareA;
        b.x+=sign*overlapX*shareB;
      }
    }
    if(!changed)break;
  }
  items.forEach(({pin,x,y,ox,oy})=>{
    const dx=x-ox,dy=y-oy,length=Math.hypot(dx,dy);
    pin.el.style.transform=`translate(-50%,-50%) translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
    pin.leader.style.width=length>10&&!pin.noLeader?`${length.toFixed(1)}px`:'0';
    pin.leader.style.transform=`rotate(${Math.atan2(dy,dx)}rad)`;
  });
  // Второстепенные подписи не двигаются: как на обычной карте, лишние скрываются до приближения.
  const placed=items.map(({x,y,w,h})=>({x,y,w,h}));
  measured.filter(item=>item.pin.minor).forEach(({pin,ox,oy,w,h})=>{
    const lift=pin.noDot?0:-(h/2+3);
    const box={x:ox,y:oy+lift,w,h};
    const hidden=placed.some(p=>Math.abs(p.x-box.x)<(p.w+box.w)/2&&Math.abs(p.y-box.y)<(p.h+box.h)/2);
    pin.el.classList.toggle('label-hidden',hidden);
    pin.el.style.transform=`translate(-50%,-50%) translate(0,${lift.toFixed(1)}px)`;
    if(!hidden)placed.push(box);
  });
}

/* ---------- Верхняя панель ---------- */
// низ верхней панели от верха карты: раздел стоит под шапкой приложения
const chromeBottom=()=>$('#chrome').getBoundingClientRect().bottom-$('#mapScreen').getBoundingClientRect().top;
function syncChromeHeight(){
  $('#crumbRow').hidden=nav.level==='china'&&!transient&&!pickHandler;
  $('#clearSearch').hidden=!searchQuery;
  const finds=findsHTML();
  $('#findRow').hidden=!finds||nav.level!=='china'||!!transient;
  if($('#findRow').dataset.key!==searchQuery+lang()){$('#findRow').dataset.key=searchQuery+lang();$('#findRow').innerHTML=finds;$('#findRow .on')?.scrollIntoView({block:'nearest',inline:'center'})}
  $('#mapScreen').style.setProperty('--chrome-bottom',`${Math.round(chromeBottom())}px`);
}

function renderBack(){
  syncChromeHeight();
  $('#backText').textContent=pickHandler?T('fm_cancel'):transient?T('fm_close'):parentOf(nav).label;
}

function renderFilterBadge(){
  const n=[filters.status,filters.visits].filter(Boolean).length;
  const el=$('#filterCount');
  el.hidden=!n;
  el.textContent=n||'';
}

const railOn=()=>isPhone()&&nav.level==='china'&&!transient&&!pickHandler&&!sheetOpen;
function applySheet(){
  const sheet=$('#sheet'),rail=railOn();
  $('#rail').hidden=!rail;
  $('#addHere').hidden=isPhone()&&nav.level!=='china'; // в городе эта кнопка есть в карточке
  if(rail)renderRail();
  sheet.classList.toggle('gone',rail);
  sheet.classList.toggle('collapsed',!sheetOpen);
  // объёмная карта и кнопки стоят над лентой или шторкой: знаем их видимую высоту
  $('#mapScreen').style.setProperty('--sheet-h',`${rail?$('#rail').offsetHeight:sheetOpen?sheet.offsetHeight:76+(isPhone()?88:0)}px`);
  $('#sheetToggle').textContent=T(nav.level==='china'&&!transient?'fm_as_map':sheetOpen?'fm_fold':'fm_unfold');
}

function setSheet(open){
  sheetOpen=open;
  applySheet();
  persist();
  setTimeout(()=>{
    if(open)keepFocusVisible();
    if(isPhone()){
      if(!open&&nav.level==='area')moveForNav();
      renderLayers();
    }else declutterPins();
  },320);
}

function renderNav(){
  renderBack();
  renderFilterBadge();
  renderPanel();
  applySheet();
  renderLayers();
}

/* ---------- Панель: карточка справа или снизу ---------- */
function row({action,id,title,sub,count,badge,cls=''}){
  return `<button type="button" class="row ${cls}" data-action="${action}" data-id="${esc(id)}"><span class="row-main"><b>${esc(title)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span>${badge?`<span class="badge ${badge.cls}">${esc(badge.label)}</span>`:''}${count!=null?`<span class="count">${esc(count)}</span>`:''}${chevron}</button>`;
}

function factoryRow(f,extraSub=''){
  const sub=[String(f.product||'').split('/')[0].trim(),extraSub].filter(x=>x&&x!=='—').join(' · ');
  return row({action:'factory',id:f.id,title:f.company_cn,sub,badge:statusInfo(f.status)});
}

const group=(content,title)=>content?`${title?`<p class="group-title">${esc(title)}</p>`:''}<div class="group">${content}</div>`:'';
const stat=(value,label)=>`<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;

// Города для выбора: сначала те, где есть ваши фабрики, потом главные торговые.
const cityCount=id=>factoriesOfCity(id).filter(listMatch).length;
function cityList(){
  const rank=c=>{const i=HUBS.indexOf(c.id);return i<0?99:i};
  const mine=cities.filter(c=>factoriesOfCity(c.id).length).sort((a,b)=>cityCount(b.id)-cityCount(a.id));
  return{mine,hubs:cities.filter(c=>isHub(c)&&!mine.includes(c)).sort((a,b)=>rank(a)-rank(b))};
}
const cityRow=c=>row({action:'city',id:c.id,title:nm(c),sub:[cnOf(c),(c.industries||[]).slice(0,2).join(', ')].filter(Boolean).join(' · '),count:cityCount(c.id)||null});
// Что ищете: одно нажатие — и на карте остаются города, где это производят. Ещё раз — снова все города.
function findsHTML(){
  return FINDS.filter(x=>findCount(x[1])).map(([key,q])=>`<button type="button" class="find ${searchQuery===findName(key)?'on':''}" aria-pressed="${searchQuery===findName(key)}" data-action="find" data-id="${esc(key)}">${esc(findName(key))}</button>`).join('');
}
const firstCard=()=>db.factories.length?'':`<button type="button" class="first" data-action="add-factory" data-id=""><span class="first-ic">${ic('plus')}</span><span class="row-main"><b>${esc(T('fm_first'))}</b><small>${esc(T('fm_first_hint'))}</small></span></button>`;
function chinaPanel(){
  const{mine,hubs}=cityList(),finds=findsHTML();
  const loose=db.factories.filter(f=>!factoryCityId(f)&&listMatch(f));
  const all=`<details class="more"><summary>${esc(T('fm_provinces'))}</summary><div class="group">${Object.keys(PROVINCES).map(key=>row({action:'province',id:key,title:nm(PROVINCES[key]),sub:cnOf(PROVINCES[key])})).join('')}</div></details>`;
  return{
    title:T('fm_pick'),
    sub:db.factories.length?T('fm_mine_n',{n:db.factories.length}):'',
    html:firstCard()+bringRow()+(finds?`<div class="finds in-sheet">${finds}</div>`:'')+group(mine.map(cityRow).join(''),T('fm_mine'))+group(loose.map(f=>factoryRow(f)).join(''),T('fm_no_city'))+group(hubs.map(cityRow).join(''),T('fm_hubs'))+all
  };
}

/* ---------- Лента городов (телефон) ---------- */
let marked=null,railTouched=false,railTimer=null;
function railCard(c){
  const n=cityCount(c.id);
  return `<button type="button" class="rcard ${n?'mine':''}" data-action="city" data-id="${esc(c.id)}" data-city="${esc(c.id)}"><b>${esc(nm(c))}</b><small>${esc((c.industries||[]).slice(0,2).join(', ')||cnOf(c))}</small>${n?`<em>${n}</em>`:''}</button>`;
}
function renderRail(){
  let title,html;
  if(searchQuery){
    const h=searchHits(),ids=new Set(h.cities.map(c=>c.id));
    h.areas.forEach(a=>ids.add(areaCityId(a)));
    const list=cities.filter(c=>ids.has(c.id)).sort((a,b)=>cityCount(b.id)-cityCount(a.id));
    title=foundText(list.length,h.factories.length);
    html=h.factories.slice(0,12).map(f=>`<button type="button" class="rcard fac" data-action="factory" data-id="${esc(f.id)}" data-city="${esc(factoryCityId(f)||'')}"><b>${esc(shortName(f.company_cn))}</b><small>${esc([nm(cityById(factoryCityId(f))),String(f.product||'').split('/')[0].trim()].filter(Boolean).join(' · '))}</small></button>`).join('')+list.map(railCard).join('')
      ||`<p class="empty">${esc(T('fm_none'))}</p>`;
  }else{
    const{mine,hubs}=cityList(),n=freshContacts().length;
    title=db.factories.length?T('fm_mine_n',{n:db.factories.length}):T('fm_pick');
    html=(db.factories.length?'':`<button type="button" class="rcard add" data-action="add-factory" data-id=""><b>${esc(T('fm_first'))}</b><small>${esc(T('fm_first_hint'))}</small></button>`)
      +(n?`<button type="button" class="rcard add" data-action="bring" data-id=""><b>${esc(T('fm_bring'))}</b><small>${esc(T('fm_bring_hint'))}</small><em>${n}</em></button>`:'')
      +[...mine,...hubs].map(railCard).join('');
  }
  $('#railTitle').textContent=title;
  const el=$('#railList');
  if(el.dataset.html===html)return;
  el.dataset.html=html;
  el.innerHTML=html;
  el.scrollLeft=0;
  railTouched=false;
  markCity(null);
}
function markCity(id){
  if(marked===id)return;
  marked=id;
  S3?.mark(id);
  $$('#railList .rcard').forEach(b=>b.classList.toggle('on',!!id&&b.dataset.city===id));
}
// Листают ленту — карта сама подходит к городу посередине.
['pointerdown','touchstart','wheel'].forEach(e=>$('#railList').addEventListener(e,()=>{railTouched=true},{passive:true}));
$('#railList').addEventListener('scroll',()=>{
  if(!railTouched)return;
  clearTimeout(railTimer);
  railTimer=setTimeout(()=>{
    if(!railOn())return;
    const el=$('#railList'),r=el.getBoundingClientRect(),atEnd=el.scrollLeft+el.clientWidth>el.scrollWidth-4;
    const mid=el.scrollLeft<4?r.left:atEnd?r.right:r.left+r.width/2;
    const best=[...el.children].filter(b=>b.dataset.city).map(b=>{const q=b.getBoundingClientRect();return{b,d:Math.abs((q.left+q.right)/2-mid)}}).sort((a,b)=>a.d-b.d)[0];
    const c=best&&cityById(best.b.dataset.city);
    if(!c)return;
    markCity(c.id);
    if(shown3)S3.look(llOf(c));
    else if(map){renderLayers();focusPoint(llOf(c),6.5)}
  },110);
},{passive:true});
$('#railAll').onclick=()=>setSheet(true);
// Компьютер: навели на город в списке — он загорается на карте.
$('#contextPanel').addEventListener('pointerover',e=>{if(shown3&&e.pointerType==='mouse')markCity(e.target.closest('[data-action="city"]')?.dataset.id||null)});
$('#contextPanel').addEventListener('pointerleave',()=>{if(shown3)markCity(null)});

// код товара, по чему ищем, код из read.js
const FINDS=[['cloth','одежд'],['shoes','обув'],['furn','мебел'],['elec','электрон'],['toys','игруш'],['cosm','косметик'],['bags','кож'],['appl','бытовая техника'],
  ['light','освещен'],['fabric','ткан'],['dish','посуд'],['pack','упаков'],['tools','инструмент'],['whole','мелкий опт']];
const findName=key=>T('fm_p_'+key);
const findText=x=>`${x.ru} ${(x.industries||[]).join(' ')}`.toLowerCase();
const findMemo={};
function findCount(q){
  if(findMemo[q]!=null)return findMemo[q];
  const terms=productTerms(q),ids=new Set();
  cities.forEach(c=>{if(terms.some(t=>findText(c).includes(t)))ids.add(c.id)});
  allAreas.forEach(a=>{if(terms.some(t=>findText(a).includes(t)))ids.add(areaCityId(a))});
  return findMemo[q]=ids.size;
}

// Поставщики из раздела «Поставщики», которых на карте ещё нет: переносятся одним нажатием, ничего не печатая.
let contacts=[];
const freshContacts=()=>contacts.filter(c=>!db.factories.some(f=>f.contactId===c.id||f.company_cn.trim()===c.name.trim()));
const bringRow=()=>{const n=freshContacts().length;return n?group(row({action:'bring',id:'',title:T('fm_bring'),sub:T('fm_bring_hint'),count:n})):''};
async function bring(){
  const add=freshContacts().map(c=>{
    const text=`${c.city||''} ${c.address||''}`,low=(c.city||'').trim().toLowerCase();
    const city=cities.find(x=>low&&[x.ru,x.en,x.cn,shortCn(x.cn)].some(v=>String(v||'').toLowerCase()===low))?.id||cityFromAddress(text)||'';
    return{id:crypto.randomUUID(),contactId:c.id,company_cn:c.name.trim(),product:c.category||'—',city,area:'',address_cn:c.address||'',contact:[c.contact_person,c.phone,c.wechat&&`WeChat: ${c.wechat}`].filter(Boolean).join(', '),
      status:'кандидат',createdAt:today()};
  });
  if(!add.length)return;
  const before=db.factories;
  db.factories=[...add,...db.factories];
  if(!await save(`Из «Поставщиков» на карту: ${add.length}`)){db.factories=before;return}
  renderAll();
  renderNav();
  toast(T('fm_bring_done',{n:add.length}));
}

const approxLegend=()=>`<p class="approx-note"><i></i>${esc(T('fm_approx'))}</p>`;

function provincePanel(){
  const p=PROVINCES[nav.province],all=citiesOf(nav.province);
  const hasData=c=>factoriesOfCity(c.id).length>0||hasStudiedAreas(c.id);
  const unassigned=db.factories.filter(f=>!factoryCityId(f)&&factoryProvince(f)===nav.province&&listMatch(f));
  const body=group(all.filter(hasData).map(cityRow).join(''),T('fm_mine'))+group(all.filter(c=>!hasData(c)).map(cityRow).join(''),T('fm_cities'))+group(unassigned.map(f=>factoryRow(f)).join(''),T('fm_no_city'));
  return{title:nm(p),sub:cnOf(p),html:body||`<p class="empty">${esc(T('fm_none'))}</p>`};
}

const addBtn=(id,cls='primary')=>`<button type="button" class="${cls}" data-action="add-factory" data-id="${esc(id)}">${ic('plus')}${esc(T('fm_add'))}</button>`;
// Все фабрики места — в поездку одним нажатием.
function tripBtn(list,id){
  const n=list.filter(f=>!visitFor(f.id)).length;
  return n?`<button type="button" data-action="trip-all" data-id="${esc(id)}">${ic('route')}${esc(T('fm_trip_all',{n}))}</button>`:'';
}
const chipList=list=>list?.length?`<div class="chips">${list.map(i=>`<span>${esc(i)}</span>`).join('')}</div>`:'';
function cityPanel(){
  const city=cityById(nav.city),all=factoriesOfCity(nav.city),list=all.filter(listMatch),hidden=all.length-list.length;
  const areaCount=a=>list.filter(f=>factoryAreaId(f)===a.id).length;
  const areas=areasOf(nav.city).slice().sort((x,y)=>areaCount(y)-areaCount(x));
  const areaBlock=areas.length?`<p class="group-title">${esc(T('fm_areas'))}</p><div class="areas">${areas.map(a=>`<button type="button" class="area" data-action="area" data-id="${esc(a.id)}">${esc(nm(a))}${areaCount(a)?`<em>${areaCount(a)}</em>`:''}</button>`).join('')}</div>`:'';
  return{
    title:nm(city),
    sub:[cnOf(city),all.length?T('fm_mine_n',{n:all.length}):''].filter(Boolean).join(' · '),
    html:chipList(city.industries)+`<div class="actions">${addBtn(city.id)}${tripBtn(list,city.id)}</div>`
      +(list.length?group(list.map(f=>factoryRow(f,nm(areaOfFactory(f)))).join('')):`<p class="empty">${esc(T(hidden?'fm_hidden':'fm_city_empty'))}</p>`)
      +areaBlock+(list.some(f=>!coordsOf(f))?approxLegend():'')
  };
}

function areaPanel(){
  const a=areaById(nav.area),all=db.factories.filter(f=>factoryAreaId(f)===a.id),list=all.filter(listMatch),source=safeUrl(a.source);
  return{
    title:nm(a),
    sub:[cnOf(a),nm(cityById(nav.city))].filter(Boolean).join(' · '),
    html:chipList(a.industries)+`<div class="actions">${addBtn(a.id)}${tripBtn(list,a.id)}</div>`
      +(list.length?group(list.map(f=>factoryRow(f)).join('')):`<p class="empty">${esc(T(all.length?'fm_hidden':'fm_city_empty'))}</p>`)
      +(list.some(f=>!coordsOf(f))?approxLegend():'')
      +(a.ref?'':`<details class="more"><summary>Что проверить</summary><p>${esc(a.needs||'Уточнить')}</p><p class="meta">${esc(STATUS_LABELS[a.status]||'')}. Обновлено: ${esc(a.updatedAt||db.updatedAt||'')}</p>${source?`<p><a href="${esc(source)}" target="_blank" rel="noopener">Источник</a></p>`:''}</details>`)
  };
}

const phoneOf=f=>(String(f.contact||'').match(/\+?\d[\d\s-]{6,}\d/)||[''])[0].replace(/[^\d+]/g,'');
const tile=(icon,label,attr,tag='button')=>`<${tag} class="tile" ${tag==='button'?'type="button"':''} ${attr}>${ic(icon)}<span>${esc(label)}</span></${tag}>`;
function factoryPanel(){
  const f=factoryById(nav.factory),a=areaOfFactory(f),st=statusInfo(f.status),point=coordsOf(f),phone=phoneOf(f);
  const url=safeUrl(f.sourceUrl)||safeUrl(f.evidence),planned=visitFor(f.id);
  const line=(k,v)=>v?`<p><b>${esc(T(k))}:</b> ${esc(v)}</p>`:'';
  const info=line('fm_f_process',f.process)+line('fm_f_terms',f.terms)+line('fm_f_notes',f.visitNotes)+line('fm_f_next',f.next)+(url?`<p><a href="${esc(url)}" target="_blank" rel="noopener">${esc(T('fm_f_link'))}</a></p>`:'');
  const copyRow=(k,v)=>v?`<div class="row row-static"><span class="row-main"><small>${esc(T(k))}</small><b class="address">${esc(v)}</b></span><button type="button" class="mini" data-action="copy" data-text="${esc(v)}">${esc(T('fm_copy'))}</button></div>`:'';
  const where=point?'':`<div class="row row-static"><span class="row-main"><small>${esc(T('fm_on_map'))}</small><b>${esc(T(a||nav.city?'fm_approx':'fm_no_point'))}</b></span><button type="button" class="mini red" data-action="place-point" data-id="${esc(f.id)}">${esc(T('fm_point'))}</button></div>`;
  return{
    title:f.company_cn,
    sub:[nm(cityById(nav.city)),nm(a)].filter(Boolean).join(' · '),
    html:`<div class="badges"><span class="badge ${st.cls}">${esc(st.label)}</span>${f.product&&f.product!=='—'?`<span class="badge">${esc(f.product)}</span>`:''}</div>
      <div class="tiles">
        ${tile('nav',T('fm_nav'),`href="${esc(amapUrl(f))}" target="_blank" rel="noopener"`,'a')}
        ${phone?tile('phone',T('fm_call'),`href="tel:${esc(phone)}"`,'a'):tile('copy',T('fm_copy_name'),`data-action="copy" data-text="${esc([f.company_cn,f.address_cn].filter(Boolean).join('\n'))}"`)}
        ${tile(planned?'check':'route',T(planned?'fm_in_trip':'fm_to_trip'),`data-action="toggle-visit" data-id="${esc(f.id)}" aria-pressed="${!!planned}"`)}
        ${tile('pen',T('fm_edit'),`data-action="edit" data-id="${esc(f.id)}"`)}
      </div>
      ${group(copyRow('fm_f_address',f.address_cn)+copyRow('fm_f_contact',f.contact)+where)}
      ${point?`<button type="button" class="link" data-action="place-point" data-id="${esc(f.id)}">${esc(T('fm_repoint'))}</button>`:''}
      ${info?`<details class="more"><summary>${esc(T('fm_more_info'))}</summary>${info}</details>`:''}`
  };
}

function searchPanel(){
  const{areas,cities:found,factories:list}=searchHits();
  const html=group(list.map(f=>factoryRow(f,nm(cityById(factoryCityId(f))))).join(''),T('fm_tab_list'))
    +group(found.map(cityRow).join(''),T('fm_cities'))
    +group(areas.map(a=>row({action:'area',id:a.id,title:nm(a),sub:[nm(cityById(areaCityId(a))),(a.industries||[]).slice(0,2).join(', ')].filter(Boolean).join(' · ')})).join(''),T('fm_areas'));
  const finds=findsHTML();
  return{
    title:searchQuery,
    sub:foundText(found.length+areas.length,list.length),
    html:(finds&&nav.level==='china'?`<div class="finds in-sheet">${finds}</div>`:'')+(html||`<p class="empty">${esc(T('fm_none'))}</p>`)
  };
}
// Подсказки под строкой поиска (телефон): печатать до конца не нужно.
function renderSuggest(){
  const el=$('#suggest'),on=isPhone()&&!!searchQuery&&root.activeElement===$('#globalSearch');
  el.hidden=!on;
  if(!on)return;
  const h=searchHits();
  const rows=[...h.factories.slice(0,3).map(f=>row({action:'factory',id:f.id,title:f.company_cn,sub:nm(cityById(factoryCityId(f)))})),
    ...h.cities.slice(0,4).map(c=>row({action:'city',id:c.id,title:nm(c),sub:[cnOf(c),(c.industries||[])[0]].filter(Boolean).join(' · ')})),
    ...h.areas.slice(0,3).map(a=>row({action:'area',id:a.id,title:nm(a),sub:nm(cityById(areaCityId(a)))}))].slice(0,5);
  el.innerHTML=rows.join('')||`<p class="empty">${esc(T('fm_none'))}</p>`;
}

function panelContent(){
  if(searchQuery)return searchPanel();
  if(transient)return transient;
  if(nav.level==='province')return provincePanel();
  if(nav.level==='city')return cityPanel();
  if(nav.level==='area')return areaPanel();
  if(nav.level==='factory')return factoryPanel();
  return chinaPanel();
}

function renderPanel({keepScroll=false}={}){
  const content=panelContent();
  const body=$('#contextPanel');
  const scroll=body.scrollTop;
  $('#sheetTitle').textContent=content.title;
  $('#sheetSub').textContent=content.sub||'';
  body.innerHTML=content.html;
  if(keepScroll){body.scrollTop=scroll;return}
  body.scrollTop=0;
  body.classList.remove('fresh');
  void body.offsetWidth;
  body.classList.add('fresh');
}

function showMapRows(rows,title,withDistance=false){
  const html=rows.map(({f,d,approx})=>factoryRow(f,withDistance?T('fm_km',{n:(approx?'≈ ':'')+d.toFixed(1)}):'')).join('');
  transient={
    title,
    sub:T('fm_mine_n',{n:rows.length}),
    html:html?group(html):`<p class="empty">${esc(T('fm_none'))}</p>`
  };
  clearSearchOnly();
  sheetOpen=true;
  renderBack();
  renderPanel();
  applySheet();
  renderLayers();
}

function clearSearchOnly(){
  searchQuery='';
  $('#globalSearch').value='';
}

/* ---------- Действия по клику: один обработчик не теряется при перерисовке ---------- */
const openOnMap=next=>{showPage('map');navigate(next)};
const actions={
  china:()=>openOnMap(toChina()),
  province:id=>openOnMap(toProvince(id)),
  city:id=>cityById(id)&&openOnMap(toCity(id)),
  area:id=>areaById(id)&&openOnMap(toArea(id)),
  factory:id=>factoryById(id)&&openOnMap(toFactory(id)),
  page:id=>showPage(id),
  'news-map':id=>{
    if(id==='china')return openOnMap(toChina());
    if(cityById(id))return openOnMap(toCity(id));
    if(areaById(id))openOnMap(toArea(id));
  },
  copy:(_,button)=>navigator.clipboard.writeText(button.dataset.text).then(()=>toast(T('fm_copied')),()=>toast(T('fm_copy_no'))),
  edit:id=>openFactory(factoryById(id)),
  'open-same':id=>{$('#factoryDialog').close();actions.factory(id)},
  'add-factory':id=>addFactoryHere(id),
  find:key=>{const el=$('#globalSearch'),name=findName(key);el.value=searchQuery===name?'':name;el.oninput({target:el})},
  'trip-all':id=>tripAll(id),
  been:id=>markBeen(id),
  'city-chip':id=>{cityChip=cityChip===id?'':id;renderFactories()},
  kind:id=>{$('#factoryForm').elements.product.value=kindText(id);touched.add('product');renderKinds()},
  bring:()=>bring(),
  place:id=>openPlace(id),
  'edit-place':id=>openPlaceForm(placeById(id)),
  'add-place':()=>openPlaceForm(null,{city:nav.city||''}),
  'place-kind':id=>{placeKind=id;renderPlaces()},
  'photo-del':id=>{placeDraft.remove.push(id);renderDraftPhotos()},
  'photo-del-new':id=>{const x=placeDraft.add.splice(+id,1)[0];if(x)URL.revokeObjectURL(x.url);renderDraftPhotos()},
  photo:id=>{const v=$('#photoView');v.querySelector('img').src=photoCache[id]||'';v.showModal()},
  'place-point':id=>placePoint(id),
  'toggle-visit':id=>toggleVisit(id),
  'save-visit':id=>saveVisit(id),
  'remove-visit':id=>removeVisit(id)
};

root.addEventListener('click',e=>{
  const target=e.target.closest('[data-action]');
  if(target)actions[target.dataset.action]?.(target.dataset.id,target);
});

function showPage(page){
  $$('.page').forEach(p=>p.classList.toggle('active',p.id===page));
  box.classList.toggle('in-page',page!=='map');
  const tab=['progress','request','places','news'].includes(page)?'more':page;
  $$('#tabbar button').forEach(b=>b.classList.toggle('active',b.dataset.page===tab));
  $('#tabbar .active')?.scrollIntoView({block:'nearest',inline:'center'});
  $$('.page.active').forEach(p=>{p.scrollTop=0});
  if(page==='news')loadDailyNews();
}
$$('#tabbar button').forEach(b=>{b.onclick=()=>showPage(b.dataset.page)});

$('#backBtn').onclick=goUp;
$('#clearSearch').onclick=()=>{const el=$('#globalSearch');el.value='';el.oninput({target:el})};
$('#globalSearch').onfocus=renderSuggest;
$('#globalSearch').onblur=()=>setTimeout(renderSuggest,220); // успеть нажать на подсказку
$('#globalSearch').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur()}};
$('#addHere').onclick=()=>addFactoryHere('');
function toggleSheetByUser(){
  // Развернуть шторку во время установки точки значит передумать.
  if(cancelPicking())return renderNav();
  setSheet(!sheetOpen);
}
$('#sheetToggle').onclick=toggleSheetByUser;
$('#sheetGrab').onclick=toggleSheetByUser;
$('#globalSearch').oninput=e=>{
  const query=e.target.value.trim();
  if(query&&!searchQuery)searchOrigin=currentView();
  searchQuery=query;
  transient=null;
  sheetOpen=!isPhone()||(nav.level!=='china'&&!!query)||(nav.level!=='china'&&sheetOpen);
  renderBack();
  renderPanel();
  applySheet();
  renderLayers();
  renderSuggest();
  clearTimeout(searchFitTimer);
  if(query)searchFitTimer=setTimeout(fitSearchResults,350);
  else if(searchOrigin){
    flyToView(searchOrigin);
    searchOrigin=null;
  }
};

/* ---------- Фильтры и инструменты ---------- */
function syncFilterInputs(){
  $('#mapStatus').value=filters.status;
  $('#mapVisits').checked=filters.visits;
}

function filtersChanged(){
  transient=null;
  renderNav();
  persist();
}

$('#filtersBtn').onclick=()=>{$('#dimRow').hidden=!S3;$('#mapDim').checked=!only2d;$('#filtersDialog').showModal()};
$('#mapStatus').oninput=e=>{filters.status=e.target.value;filtersChanged()};
$('#mapVisits').oninput=e=>{filters.visits=e.target.checked;filtersChanged()};
$('#clearMapFilters').onclick=()=>{
  filters={product:'',status:'',visits:false};
  syncFilterInputs();
  filtersChanged();
};

const closeFilters=()=>$('#filtersDialog').close();

function kmBetween(a,b){
  const rad=x=>x*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}

function setWorkPoint(lat,lng,accuracy=0,label='Выбранная точка'){
  workPoint={lat,lng,accuracy,label};
  try{sessionStorage.setItem('china-map-workpoint',JSON.stringify(workPoint))}catch{}
  if(workPointLayer)map.removeLayer(workPointLayer);
  workPointLayer=L.layerGroup().addTo(map);
  const me=label==='Моё местоположение';
  if(accuracy>0)L.circle([lat,lng],{radius:accuracy,color:me?'#2f7cf6':ACCENT,weight:1,fillOpacity:.08,interactive:false}).addTo(workPointLayer);
  const dot=me
    ?L.marker([lat,lng],{icon:L.divIcon({className:'me-dot',html:'<i></i>',iconSize:[22,22]}),title:T('fm_me_here'),zIndexOffset:3000,keyboard:false})
    :L.circleMarker([lat,lng],{radius:8,color:'#B50919',weight:3,fillColor:'#fff',fillOpacity:1});
  dot.on('click',e=>{L.DomEvent.stop(e);openAddPopup(L.latLng(lat,lng),T('fm_me_here'))});
  dot.addTo(workPointLayer);
  if(nearAfter){nearAfter=false;showNear()}
}

/* ---------- «Где я» и «Добавить сюда» ----------
   Кнопка с прицелом показывает, где вы, и дальше следит за перемещением, пока карта открыта.
   Долгое нажатие на карту (на компьютере — правая кнопка) открывает «Добавить сюда: место или фабрику». */
let watchId=null,meFollowed=false,longPressAt=0;
// Долгое нажатие пальцем. Своё, потому что в приложении iPhone браузер сам «долгое нажатие» не присылает.
function watchLongPress(){
  const el=map.getContainer();
  let timer=null,start=null;
  const cancel=()=>{clearTimeout(timer);timer=null};
  el.addEventListener('touchstart',e=>{
    cancel();
    if(e.touches.length!==1)return;
    const t=e.touches[0];
    start={x:t.clientX,y:t.clientY};
    timer=setTimeout(()=>{
      timer=null;
      longPressAt=Date.now();
      if(navigator.vibrate)try{navigator.vibrate(15)}catch{}
      openAddPopup(map.mouseEventToLatLng({clientX:start.x,clientY:start.y}));
    },550);
  },{passive:true});
  el.addEventListener('touchmove',e=>{
    if(!timer)return;
    const t=e.touches[0];
    if(e.touches.length!==1||Math.hypot(t.clientX-start.x,t.clientY-start.y)>10)cancel();
  },{passive:true});
  el.addEventListener('touchend',cancel,{passive:true});
  el.addEventListener('touchcancel',cancel,{passive:true});
  // нажатие, которое было долгим, не должно ещё и открыть провинцию под пальцем
  el.addEventListener('click',e=>{if(Date.now()-longPressAt<800){e.stopPropagation();e.preventDefault()}},true);
}
function nearestCityId(lat,lng){
  let best=null,bestKm=80;   // дальше 80 км — город не подставляем
  cities.forEach(c=>{
    if(c.lat==null)return;
    const d=kmBetween({lat,lng},{lat:+c.lat,lng:+c.lng});
    if(d<bestKm){bestKm=d;best=c.id}
  });
  return best||'';
}
function openAddPopup(latlng,title=''){
  if(pickingPoint)return;
  const lat=+latlng.lat.toFixed(6),lng=+latlng.lng.toFixed(6);
  if(!coordsOf({lat,lng}))return toast(T('fm_bad_point'));
  const box=document.createElement('div');
  box.className='add-pop';
  box.innerHTML=`${title?`<b>${esc(title)}</b>`:''}<small>${esc(T('fm_add_here'))}</small>
    <button type="button" class="primary" data-add="place"><svg class="icon"><use href="#i-pin"/></svg>${esc(T('fm_place'))}</button>
    <button type="button" data-add="factory"><svg class="icon"><use href="#i-factory"/></svg>${esc(T('fm_add_short'))}</button>`;
  box.addEventListener('click',e=>{
    const b=e.target.closest('[data-add]');
    if(!b)return;
    map.closePopup();
    const city=nearestCityId(lat,lng);
    if(b.dataset.add==='place')return openPlaceForm(null,{city:city||nav.city||'',lat,lng});
    addFactoryHere(city);
    const form=$('#factoryForm');
    form.elements.lat.value=lat;
    form.elements.lng.value=lng;
    $('#factoryMore').open=true;
  });
  L.popup({className:'add-popup',closeButton:true,autoPanPaddingTopLeft:[10,120],minWidth:180}).setLatLng([lat,lng]).setContent(box).openOn(map);
}
function stopWatching(){
  if(watchId!=null)navigator.geolocation.clearWatch(watchId);
  watchId=null;
}
function locateMe(){
  if(!navigator.geolocation)return askForPoint(T('fm_geo_no'));
  const btn=$('#locateBtn');
  // уже знаем, где вы — просто вернуться к точке
  if(watchId!=null&&workPoint&&workPoint.label==='Моё местоположение'){
    flat=true;renderLayers();
    whenMapReady(()=>map.flyTo([workPoint.lat,workPoint.lng],Math.max(map.getZoom(),14),{animate:animateOption()}));
    return;
  }
  btn.classList.add('busy');
  meFollowed=false;
  stopWatching();
  watchId=navigator.geolocation.watchPosition(p=>{
    btn.classList.remove('busy');
    btn.classList.add('on');
    if(!flat){flat=true;renderLayers()}
    setWorkPoint(p.coords.latitude,p.coords.longitude,p.coords.accuracy,'Моё местоположение');
    if(!meFollowed){
      meFollowed=true;
      whenMapReady(()=>map.flyTo([p.coords.latitude,p.coords.longitude],15,{animate:animateOption()}));
      toast(T('fm_me_ok'));
    }
  },err=>{
    btn.classList.remove('busy','on');
    stopWatching();
    askForPoint(T(err&&err.code===1?'fm_geo_deny':'fm_geo_no'));
  },{enableHighAccuracy:true,timeout:15000,maximumAge:5000});
}
// карта в фоне — не тратим батарею; вернулись — снова следим
document.addEventListener('visibilitychange',()=>{
  if(O.dead)return;
  if(document.hidden){if(watchId!=null){stopWatching();$('#locateBtn').dataset.resume='1'}}
  else if($('#locateBtn').dataset.resume){delete $('#locateBtn').dataset.resume;meFollowed=true;locateMe()}
});

function askForPoint(message){
  flat=true;
  toast(message);
  pickingPoint=true;
  renderLayers();
  map.once('click',e=>{
    pickingPoint=false;
    setWorkPoint(e.latlng.lat,e.latlng.lng,0,'Выбранная точка');
    
  });
}

// Пользователь сам ставит точку по подложке: статус фабрики от этого не меняется.
function cancelPicking(){
  if(!pickHandler)return false;
  map.off('click',pickHandler);
  pickHandler=null;
  pickingPoint=false;
  $('#mapScreen').classList.remove('picking');
  sheetOpen=true;
  return true;
}

function placePoint(id){
  const f=factoryById(id)||placeById(id),isPlace=!factoryById(id);
  if(!f||pickHandler)return;
  pickingPoint=true;
  $('#mapScreen').classList.add('picking');
  $('#sheetSub').textContent=T('fm_pick_point');
  renderBack();
  if(isPhone())setSheet(false);
  toast(T('fm_pick_point'));
  pickHandler=async e=>{
    const candidate={lat:+e.latlng.lat.toFixed(6),lng:+e.latlng.lng.toFixed(6)};
    cancelPicking();
    if(!coordsOf(candidate)){
      toast(T('fm_bad_point'));
      return renderNav();
    }
    const before={lat:f.lat,lng:f.lng,pointSource:f.pointSource};
    Object.assign(f,candidate,{pointSource:`Поставлена вручную на карте ${today()}`});
    if(!await save(`Точка на карте: ${f.company_cn||f.name}`))Object.assign(f,before);
    renderAll();
    if(isPlace){refreshPlacePanel(id);renderBack();return}
    renderNav();
    moveForNav();
  };
  map.on('click',pickHandler);
}

$('#locateBtn').onclick=locateMe;
// Где стоит фабрика: точка, иначе середина района или города (тогда approx).
function posOf(f){
  const c=coordsOf(f);
  if(c)return{ll:c,approx:false};
  const a=areaOfFactory(f);
  if(a)return{ll:[a.lat,a.lng],approx:true};
  const city=cityById(factoryCityId(f));
  return city?{ll:llOf(city),approx:true}:null;
}
// «Рядом со мной»: где вы, карта узнаёт сама и сразу показывает фабрики.
let nearAfter=false;
function showNear(){
  const radius=Number($('#nearRadius').value);
  const rows=db.factories.filter(listMatch).map(f=>({f,p:posOf(f)})).filter(x=>x.p).map(({f,p})=>({f,d:kmBetween(workPoint,{lat:p.ll[0],lng:p.ll[1]}),approx:p.approx})).filter(x=>x.d<=radius).sort((a,b)=>a.d-b.d);
  showMapRows(rows,T('fm_near_title',{n:radius}),true);
}
$('#nearbyBtn').onclick=()=>{
  closeFilters();
  if(workPoint)return showNear();
  nearAfter=true;
  locateMe();
};

function restoreWorkPoint(){
  try{
    const p=JSON.parse(sessionStorage.getItem('china-map-workpoint')||'null');
    if(p)setWorkPoint(p.lat,p.lng,p.accuracy,p.label);
  }catch{}
}

/* ---------- Новости ---------- */
function workNews(){
  return db.logs.slice(0,8).map((x,i)=>({id:`work-${i}`,theme:'work',title:x.text,publishedAt:x.date,territory:'Моя база',changed:'Изменение записано в рабочей базе.',affected:'Ваша работа с фабриками, районами и визитами.',lastChecked:x.date}));
}

function newsCard(n){
  const url=safeUrl(n.sourceUrl);
  return `<article class="card news-card"><div>
    <span class="badge ${n.theme==='work'?'':'blue'}">${esc(NEWS_THEMES[n.theme]||n.theme)}</span>${n.project?' <span class="badge orange">Проект правила</span>':''}
    <h3>${esc(n.title)}</h3>
    <p class="meta">${esc(n.publishedAt||'дата не указана')} · ${esc(n.territory||'территория не указана')}${n.effectiveAt?` · действует с ${esc(n.effectiveAt)}`:''}</p>
    ${n.cnTitle?`<p class="cn">${esc(n.cnTitle)}</p>`:''}
    <p><b>Что изменилось:</b> ${esc(n.changed||'уточнить')}</p>
    <p><b>Кого касается:</b> ${esc(n.affected||'уточнить')}</p>
    <p class="meta">Проверено: ${esc(n.lastChecked||'не указано')}</p>
  </div><div class="actions">
    ${url?`<a class="button" href="${esc(url)}" target="_blank" rel="noopener">Первоисточник</a>`:''}
    ${n.mapTarget?`<button type="button" data-action="news-map" data-id="${esc(n.mapTarget)}">Показать на карте</button>`:''}
  </div></article>`;
}

/* ---------- Свежие новости дня (только администратор) ----------
   Подборку каждое утро собирает Cloudflare (worker/index.js → scripts/news_core.mjs) и отдаёт с ulafactory.com/news.json.
   Это заголовки и ссылки из открытых лент, их никто не проверял; в базу карты они не записываются. */
const DAILY_NEWS_URL='https://ulafactory.com/news.json'; // полный адрес: приложение iPhone пока открывает карту со старого адреса
const DAILY_STEP=20;
let daily=null,dailyLoading=false,dailyShown=DAILY_STEP;
const dailyDate=iso=>{
  const d=new Date(iso),days=Math.round((new Date().setHours(0,0,0,0)-new Date(iso).setHours(0,0,0,0))/864e5);
  const time=d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  return days===0?`сегодня, ${time}`:days===1?`вчера, ${time}`:d.toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
};
async function loadDailyNews(){
  if(!isAdmin()||daily||dailyLoading)return;
  dailyLoading=true;
  $('#dailyMeta').textContent='Загружаю…';
  try{
    const res=await fetch(DAILY_NEWS_URL,{cache:'no-cache'});
    if(!res.ok)throw Error('HTTP '+res.status);
    const data=await res.json();
    if(!Array.isArray(data.items))throw Error('нет списка');
    daily=data;
  }catch(e){
    console.warn('Свежие новости не загрузились',e);
  }finally{dailyLoading=false}
  renderDaily();
}
function renderDaily(){
  if(!daily){
    $('#dailyMeta').textContent='Свежие новости не загрузились. Проверьте интернет и откройте раздел снова.';
    $('#dailyList').innerHTML='';$('#dailyMore').hidden=true;return;
  }
  const theme=$('#dailyTheme').value,region=$('#dailyRegion').value;
  const list=daily.items.filter(n=>(!theme||n.theme===theme)&&(!region||n.region===region));
  const age=Math.floor((Date.now()-new Date(daily.updatedAt))/864e5);
  $('#dailyMeta').textContent=(age>=2?`⚠ Подборка не обновлялась ${age} дн. · `:`Обновлено ${dailyDate(daily.updatedAt)} · `)+
    'Заголовки из открытых лент Google Новостей за 2–3 дня, не проверены. Полный текст — по ссылке у источника.';
  $('#dailyList').innerHTML=list.length?list.slice(0,dailyShown).map(n=>{
    const url=safeUrl(n.url);
    return `<a class="daily-item" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><b>${esc(n.title)}</b>
      <span class="meta">${esc(n.source||'источник не указан')} · ${esc(dailyDate(n.publishedAt))} · ${esc(daily.regions?.[n.region]||n.region)} · ${esc(daily.themes?.[n.theme]||n.theme)}</span></a>`;
  }).join(''):'<p class="notice">По этому выбору сегодня новостей нет.</p>';
  $('#dailyMore').hidden=list.length<=dailyShown;
}
['dailyTheme','dailyRegion'].forEach(id=>{$('#'+id).oninput=()=>{dailyShown=DAILY_STEP;renderDaily()}});
$('#dailyMore').onclick=()=>{dailyShown+=DAILY_STEP;renderDaily()};

function renderNews(){
  const external=[...db.news].sort((a,b)=>(b.publishedAt||'').localeCompare(a.publishedAt||''));
  const theme=$('#newsTheme').value,territory=$('#newsTerritory').value;
  const list=[...external,...workNews()].filter(n=>(!theme||n.theme===theme)&&(!territory||(n.territory||'').includes(territory)));
  $('#newsList').innerHTML=list.length?list.map(newsCard).join(''):'<article class="notice">Подходящих новостей нет.</article>';
}
['newsTheme','newsTerritory'].forEach(id=>{$('#'+id).oninput=renderNews});

$('#addNews').onclick=()=>{
  const form=$('#newsForm');
  form.reset();
  form.elements.lastChecked.value=today();
  $('#newsDialog').showModal();
};
$('#newsForm').onsubmit=async e=>{
  e.preventDefault();
  const n=Object.fromEntries(new FormData(e.target));
  n.id=crypto.randomUUID();
  n.project=!!e.target.elements.project.checked;
  if(db.news.some(x=>x.sourceUrl===n.sourceUrl))return toast('Эта публикация уже есть в ленте');
  db.news.push(n);
  if(await save(`Новость: ${n.title}`)){
    $('#newsDialog').close();
    renderNews();
    renderPanel({keepScroll:true});
  }else db.news.pop();
};
$('#importNews').onchange=e=>{
  const file=e.target.files[0];
  if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{
    try{
      const input=JSON.parse(reader.result);
      importedNews=Array.isArray(input)?input:input.news||[];
      const duplicates=importedNews.filter(n=>db.news.some(x=>x.sourceUrl===n.sourceUrl)).length;
      $('#newsImportPreview').innerHTML=`<h3>Предпросмотр: ${importedNews.length} публикаций</h3><p>Повторы по ссылке: ${duplicates}; они не будут добавлены.</p><button id="confirmNewsImport" type="button" class="primary">Импортировать новые</button>`;
      $('#confirmNewsImport').onclick=async()=>{
        const add=importedNews.filter(n=>n.sourceUrl&&!db.news.some(x=>x.sourceUrl===n.sourceUrl)).map(n=>({...n,id:n.id||crypto.randomUUID(),lastChecked:n.lastChecked||today()}));
        db.news.push(...add);
        await save(`Импорт новостей: ${add.length}`);
        $('#newsImportPreview').innerHTML=`<p>Добавлено: ${add.length}. Повторы пропущены.</p>`;
        renderNews();
      };
    }catch{toast('Нужен JSON-массив новостей или объект с полем news')}
  };
  reader.readAsText(file);
};

/* ---------- Поездка ---------- */
function planVisit(id){
  const v=db.visits.find(x=>x.factoryId===id);
  if(v)v.status='planned';
  else db.visits.push({id:crypto.randomUUID(),factoryId:id,status:'planned',date:today(),operations:'',next:''});
}
// Изменение поездок целиком: не сохранилось — возвращаем как было.
async function changeVisits(note,run){
  const before=JSON.stringify([db.visits,db.factories]);
  run();
  const ok=await save(note);
  if(!ok)[db.visits,db.factories]=JSON.parse(before);
  renderAll();
  renderNav();
  return ok;
}
async function toggleVisit(id){
  const f=factoryById(id),current=visitFor(id);
  if(!f)return;
  await changeVisits(`${current?'Убрана из поездки':'В поездку'}: ${f.company_cn}`,()=>{if(current)current.status='removed';else planVisit(id)});
}
async function tripAll(id){
  const list=db.factories.filter(f=>(areaById(id)?factoryAreaId(f):factoryCityId(f))===id&&listMatch(f)&&!visitFor(f.id));
  if(list.length&&await changeVisits(`В поездку: ${list.length}`,()=>list.forEach(f=>planVisit(f.id))))toast(T('fm_trip_added',{n:list.length}));
}
// «Был здесь»: визит закрыт, и у самой фабрики статус меняется сам.
async function markBeen(id){
  const v=db.visits.find(x=>x.id===id),f=v&&factoryById(v.factoryId);
  if(!f)return;
  await changeVisits(`Был на фабрике: ${f.company_cn}`,()=>{v.status='visited';v.date=today();f.status='посещена лично';f.checkedOn=today()});
}

function amapUrl(f){
  const c=coordsOf(f);
  return c?`https://uri.amap.com/marker?position=${encodeURIComponent(c[1])},${encodeURIComponent(c[0])}&name=${encodeURIComponent(f.company_cn)}`:`https://www.amap.com/search?query=${encodeURIComponent(f.address_cn||f.company_cn)}`;
}

// Порядок объезда: от вас (или от первой) каждый раз к ближайшей следующей.
function routeOrder(list){
  const left=list.map(x=>({...x,p:posOf(x.f)})),out=[];
  let at=workPoint?[workPoint.lat,workPoint.lng]:null;
  while(left.length){
    let best=0,min=Infinity;
    left.forEach((x,i)=>{const d=!x.p?1e6:at?kmBetween({lat:at[0],lng:at[1]},{lat:x.p.ll[0],lng:x.p.ll[1]}):0;if(d<min){min=d;best=i}});
    const x=left.splice(best,1)[0];
    x.km=at&&x.p&&out.length?min:null;
    if(x.p)at=x.p.ll;
    out.push(x);
  }
  return out;
}
const tripRows=status=>db.visits.filter(v=>v.status===status).map(v=>({v,f:factoryById(v.factoryId)})).filter(x=>x.f);
function renderTrips(){
  const plan=routeOrder(tripRows('planned')),been=tripRows('visited');
  const form=v=>`<details class="more"><summary>${esc(T('fm_result'))}</summary><div class="trip-form">
      <label>${esc(T('fm_date'))}<input type="date" data-visit-date="${esc(v.id)}" value="${esc(v.date||'')}"></label>
      <label>${esc(T('fm_seen'))}<textarea data-visit-operations="${esc(v.id)}">${esc(v.operations||'')}</textarea></label>
      <label>${esc(T('fm_f_next'))}<textarea data-visit-next="${esc(v.id)}">${esc(v.next||'')}</textarea></label>
      <div class="actions"><button type="button" class="primary" data-action="save-visit" data-id="${esc(v.id)}">${esc(T('fm_save'))}</button><button type="button" data-action="remove-visit" data-id="${esc(v.id)}">${esc(T('fm_remove'))}</button></div></div></details>`;
  const card=({v,f,km},i)=>`<article class="stop">${i==null?`<span class="stop-n done">${ic('check')}</span>`:`<span class="stop-n">${i+1}</span>`}<div>
      ${km!=null&&km>=.5?`<small class="stop-km">${esc(T('fm_km',{n:'≈ '+(km<10?km.toFixed(1):Math.round(km))}))}</small>`:''}
      <button type="button" class="stop-name" data-action="factory" data-id="${esc(f.id)}"><b>${esc(f.company_cn)}</b><small>${esc([nm(cityById(factoryCityId(f))),nm(areaOfFactory(f)),String(f.product||'').split('/')[0].trim()].filter(Boolean).join(' · '))}</small></button>
      ${i==null?'':`<div class="actions"><a class="button primary" href="${esc(amapUrl(f))}" target="_blank" rel="noopener">${ic('nav')}${esc(T('fm_nav'))}</a><button type="button" data-action="been" data-id="${esc(v.id)}">${ic('check')}${esc(T('fm_been'))}</button></div>`}
      ${form(v)}</div></article>`;
  $('#tripList').innerHTML=(plan.length?`<div class="stops">${plan.map((x,i)=>card(x,i)).join('')}</div>`:`<article class="notice"><b>${esc(T('fm_trip_empty'))}</b><p>${esc(T('fm_trip_empty_hint'))}</p></article>`)
    +(been.length?`<p class="group-title">${esc(T('fm_been_list'))}</p><div class="stops">${been.map(x=>card(x)).join('')}</div>`:'');
  // собрать поездку по городу — одним нажатием
  $('#tripAdd').innerHTML=cityList().mine.map(c=>({c,n:factoriesOfCity(c.id).filter(f=>!visitFor(f.id)).length})).filter(x=>x.n).map(({c,n})=>`<button type="button" class="kind-chip" data-action="trip-all" data-id="${esc(c.id)}">+ ${esc(nm(c))} <em>${n}</em></button>`).join('');
  $('#tripActions').hidden=!plan.length;
}
// Маршрут на карте: остановки по порядку, соединённые линией.
function renderRoute(points){
  L.polyline(points.map(p=>p.ll),{color:ACCENT,weight:4,opacity:.75,dashArray:'2 9',lineCap:'round',interactive:false}).addTo(pinLayer);
  points.forEach((p,i)=>addPin(p.ll,{title:`${i+1}. ${shortName(p.f.company_cn)}`,kind:'factory-pin',label:p.f.company_cn},()=>navigate(toFactory(p.f.id))));
}
$('#showVisits').onclick=()=>{
  const plan=routeOrder(tripRows('planned')).filter(x=>x.p);
  if(!plan.length)return toast(T('fm_no_point'));
  showPage('map');
  clearOverlayPanels();
  transient={title:T('fm_trip_map'),sub:T('fm_mine_n',{n:plan.length}),route:plan.map(x=>({ll:x.p.ll,f:x.f})),
    html:group(plan.map((x,i)=>row({action:'factory',id:x.f.id,title:`${i+1}. ${x.f.company_cn}`,sub:[nm(cityById(factoryCityId(x.f))),x.km?T('fm_km',{n:'≈ '+Math.round(x.km)}):''].filter(Boolean).join(' · ')})).join(''))+(plan.some(x=>x.p.approx)?approxLegend():'')};
  sheetOpen=true;
  flat=true;
  renderNav();
  if(plan.length>1)focusBounds(L.latLngBounds(plan.map(x=>x.p.ll)).pad(.2),14);else focusPoint(plan[0].p.ll,12);
};

async function saveVisit(id){
  const v=db.visits.find(x=>x.id===id);
  if(!v)return;
  const field=name=>$(`[data-visit-${name}="${id}"]`).value;
  const next={date:field('date'),operations:field('operations'),next:field('next')};
  await changeVisits('Итог визита обновлён',()=>Object.assign(v,next));
}

async function removeVisit(id){
  const v=db.visits.find(x=>x.id===id);
  if(v)await changeVisits('Фабрика убрана из поездки',()=>{v.status='removed'});
}

$('#copyTripAddresses').onclick=async()=>{
  const text=routeOrder(tripRows('planned')).map(({f})=>[f.company_cn,f.address_cn].filter(Boolean).join('\n')).join('\n\n');
  if(!text)return toast(T('fm_trip_empty'));
  try{await navigator.clipboard.writeText(text);toast(T('fm_copied'))}catch{toast(T('fm_copy_no'))}
};

/* ---------- Фабрики ---------- */
let cityChip='';
function renderFactories(){
  const q=$('#factorySearch').value.trim(),terms=productTerms(q),{mine}=cityList();
  if(cityChip&&!mine.some(c=>c.id===cityChip))cityChip='';
  $('#cityChips').innerHTML=mine.length>1?[{id:'',n:db.factories.length,t:T('fm_all')},...mine.map(c=>({id:c.id,n:factoriesOfCity(c.id).length,t:nm(c)}))].map(x=>`<button type="button" class="kind-chip ${cityChip===x.id?'on':''}" data-action="city-chip" data-id="${esc(x.id)}">${esc(x.t)} <em>${x.n}</em></button>`).join(''):'';
  const text=f=>`${Object.values(f).join(' ')} ${nm(cityById(factoryCityId(f)))} ${nm(areaOfFactory(f))}`.toLowerCase();
  const list=db.factories.filter(f=>(!terms.length||terms.some(t=>text(f).includes(t)))&&(!cityChip||factoryCityId(f)===cityChip));
  $('#factoryList').innerHTML=list.length?`<div class="fcards">${list.map(f=>{
    const st=statusInfo(f.status),planned=visitFor(f.id);
    return `<article class="fcard"><button type="button" class="stop-name" data-action="factory" data-id="${esc(f.id)}"><span class="badge ${st.cls}">${esc(st.label)}</span><b>${esc(f.company_cn)}</b><small>${esc([nm(cityById(factoryCityId(f)))||T('fm_no_city'),nm(areaOfFactory(f)),f.product==='—'?'':f.product].filter(Boolean).join(' · '))}</small></button>
      <div class="fbtns"><a class="button" href="${esc(amapUrl(f))}" target="_blank" rel="noopener">${ic('nav')}${esc(T('fm_nav'))}</a><button type="button" class="${planned?'on':''}" aria-pressed="${!!planned}" data-action="toggle-visit" data-id="${esc(f.id)}">${ic(planned?'check':'route')}${esc(T(planned?'fm_in_trip':'fm_to_trip'))}</button><button type="button" class="sq" data-action="edit" data-id="${esc(f.id)}" aria-label="${esc(T('fm_edit'))}" title="${esc(T('fm_edit'))}">${ic('pen')}</button></div></article>`;
  }).join('')}</div>`:db.factories.length?`<p class="empty">${esc(T('fm_none'))}</p>`:bringRow()+firstCard();
}
$('#factorySearch').oninput=renderFactories;

// id: район или город, откуда добавляют фабрику. Без id — то место, которое сейчас открыто на карте.
function addFactoryHere(id){
  openFactory();
  const form=$('#factoryForm');
  const a=areaById(id)||(!id&&nav.area?areaById(nav.area):null);
  const c=a?cityById(areaCityId(a)):cityById(id)||(!id&&nav.city?cityById(nav.city):null);
  if(c)fillAreaSelect(c.id);
  if(a)form.elements.area.value=a.id;
}

// Район выбирается внутри города. У города без районов поле «Район» скрыто.
function fillAreaSelect(cityId,selected=''){
  const form=$('#factoryForm'),list=cityId?areasOf(cityId):[];
  form.elements.city.value=cityId||'';
  form.elements.area.innerHTML=`<option value="">${esc(T('fm_f_unknown'))}</option>`+list.map(a=>`<option value="${esc(a.id)}">${esc([nm(a),cnOf(a)].filter(Boolean).join(' · '))}</option>`).join('');
  form.elements.area.value=list.some(a=>a.id===selected)?selected:'';
  $('#areaField').hidden=!list.length;
}

function syncEvidence(){
  const form=$('#factoryForm');
  $('#evidenceField').hidden=form.elements.status.value!=='производство подтверждено источниками'&&!form.elements.evidence.value.trim();
}

function openFactory(f){
  const form=$('#factoryForm');
  form.reset();
  $('#formTitle').textContent=T(f?'fm_edit_title':'fm_add');
  $('#smartBox').hidden=!!f;
  $('#smartGot').hidden=true;
  $('#sameBox').hidden=true;
  touched=new Set(f?['company_cn','product','address_cn','city','area','contact']:[]);
  Object.entries(f||{}).forEach(([k,v])=>{if(form.elements[k]&&k!=='city'&&k!=='area')form.elements[k].value=v});
  fillAreaSelect(f?factoryCityId(f):'',f?.area||'');
  syncEvidence();
  renderKinds();
  // Дополнительные поля раскрыты, только если в них уже что-то записано.
  $('#factoryMore').open=!!f&&['process','lat','lng','terms','visitNotes','next'].some(k=>String(f[k]??'').trim());
  $('#deleteFactory').hidden=!f;
  $('#factoryDialog').showModal();
  $('#factoryDialog').scrollTop=0;
  if(!f&&!isPhone())$('#smartText').focus();
}
$('#factoryForm').elements.city.onchange=e=>{touched.add('city');fillAreaSelect(e.target.value)};
$('#factoryForm').elements.area.onchange=()=>touched.add('area');

/* ---------- Заполнить само ----------
   Вставили сообщение из WeChat, визитку или объявление — имя, адрес, телефон, товар, город и район встают на места (read.js).
   То, что человек поправил сам, больше не трогаем. */
let touched=new Set();
const kindText=key=>{const k=U.fmapKinds.find(x=>x[0]===key);return[findName(key),lang()!=='zh'&&k?k[1]:''].filter(Boolean).join(' / ')};
function renderKinds(){
  const now=$('#factoryForm').elements.product.value.trim();
  $('#kindPick').innerHTML=U.fmapKinds.map(([key])=>`<button type="button" class="find ${now===kindText(key)?'on':''}" data-action="kind" data-id="${key}">${esc(findName(key))}</button>`).join('');
}
// Город по тексту: по-китайски или латиницей, а если не вышло — по русскому названию.
function cityByText(text){
  const id=cityFromAddress(text);
  if(id||!text)return id;
  const low=` ${text.toLowerCase().replace(/[^a-zа-яё一-鿿]+/g,' ')} `,found=cities.filter(c=>c.ru&&low.includes(` ${c.ru.toLowerCase()} `));
  return found.length===1?found[0].id:null;
}
function placeByText(...texts){
  for(const text of texts){
    const city=cityByText(text);
    if(city)return{city,area:areaFromAddress(text,city)||areasOf(city).find(a=>a.ru.length>3&&text.toLowerCase().includes(a.ru.toLowerCase()))?.id||''};
  }
  // в адресе только район: если такой один на всю страну — город узнаём по нему
  for(const text of texts){
    const hit=allAreas.filter(a=>shortCn(a.cn).length>1&&new RegExp(`${shortCn(a.cn)}(区|县|镇|市|街道)`).test(text||''));
    if(hit.length===1)return{city:areaCityId(hit[0]),area:hit[0].id};
  }
  return null;
}
function setPlace(p){
  if(!p||touched.has('city'))return false;
  fillAreaSelect(p.city,touched.has('area')?$('#factoryForm').elements.area.value:p.area);
  return true;
}
const digits=s=>String(s||'').replace(/\D/g,'');
// Такая фабрика уже есть: то же имя или тот же телефон.
function checkSame(){
  const e=$('#factoryForm').elements,name=e.company_cn.value.trim(),tel=digits(phoneOf({contact:e.contact.value}));
  const f=db.factories.find(x=>x.id!==e.id.value&&(name&&x.company_cn.trim()===name||tel.length>6&&digits(phoneOf(x))===tel)),el=$('#sameBox');
  el.hidden=!f;
  if(f)el.innerHTML=`<span>${esc(T('fm_same',{name:f.company_cn}))}</span><button type="button" class="mini" data-action="open-same" data-id="${esc(f.id)}">${esc(T('fm_open'))}</button>`;
}
function applySmart(text){
  const x=U.fmapRead(text),e=$('#factoryForm').elements,got=[];
  const put=(name,value,label)=>{if(!value||touched.has(name))return;e[name].value=value;got.push(T(label))};
  put('company_cn',x.name,'fm_f_name');
  put('product',x.product||(x.kind?kindText(x.kind):''),'fm_f_product');
  put('address_cn',x.address,'fm_f_address');
  put('contact',[x.person,x.phone,x.wechat&&x.wechat!==x.phone?`WeChat: ${x.wechat}`:x.wechat?'WeChat':''].filter(Boolean).join(', '),'fm_f_contact');
  put('sourceUrl',x.url,'fm_f_link');
  if(x.lat){e.lat.value=x.lat;e.lng.value=x.lng;got.push(T('fm_f_point'))}
  if(setPlace(placeByText(x.address,x.name,text)||(x.lat&&nearestCityId(x.lat,x.lng)?{city:nearestCityId(x.lat,x.lng),area:''}:null)))got.push(T('fm_f_city'));
  const el=$('#smartGot');
  el.hidden=!text.trim();
  el.className=got.length?'ok':'';
  el.textContent=got.length?T('fm_smart_got',{list:got.map(s=>s.toLowerCase()).join(', ')}):T('fm_smart_none');
  renderKinds();
  checkSame();
}
let smartTimer=null;
$('#smartText').oninput=e=>{clearTimeout(smartTimer);smartTimer=setTimeout(()=>applySmart(e.target.value),250)};
$('#smartPaste').onclick=async()=>{
  const el=$('#smartText');
  try{const text=await navigator.clipboard.readText();if(text.trim())el.value=text}catch{if(!el.value.trim())toast(T('fm_smart_hand'))}
  if(el.value.trim())applySmart(el.value);else el.focus();
};
// Заполняют руками: товар подскажет название, город — адрес.
['company_cn','product','address_cn','contact'].forEach(name=>{
  $('#factoryForm').elements[name].addEventListener('input',e=>{
    touched.add(name);
    const x=U.fmapRead(e.target.value),f=$('#factoryForm').elements;
    if(name==='company_cn'&&x.kind&&!touched.has('product'))f.product.value=kindText(x.kind);
    if(name==='company_cn'||name==='address_cn')setPlace(placeByText(f.address_cn.value,f.company_cn.value));
    renderKinds();
    checkSame();
  });
});
$$('#factoryForm input[name="status"]').forEach(r=>{r.onchange=syncEvidence});

$('#deleteFactory').onclick=async()=>{
  const form=$('#factoryForm'),id=form.elements.id.value,f=factoryById(id);
  if(!f||!confirm(`Удалить фабрику «${f.company_cn}» с карты? Её поездки тоже удалятся.`))return;
  const before={factories:db.factories,visits:db.visits};
  db.factories=db.factories.filter(x=>x.id!==id);
  db.visits=db.visits.filter(v=>v.factoryId!==id);
  if(!await save(`Фабрика удалена: ${f.company_cn}`)){Object.assign(db,before);return}
  $('#factoryDialog').close();
  renderAll();
  if(nav.level==='factory'&&nav.factory===id){
    const c=factoryCityId(f);
    navigate(cityById(c)?toCity(c):toChina(),{record:false});
  }else renderNav();
};
$('#addFactory').onclick=()=>openFactory();
$$('dialog .close, dialog .close-text').forEach(b=>{b.onclick=()=>b.closest('dialog').close()});
$$('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d)d.close()}));

$('#factoryForm').onsubmit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  if((f.lat||f.lng)&&!coordsOf(f))return toast(T('fm_bad_point'));
  if(f.status==='производство подтверждено источниками'&&!String(f.evidence||'').trim()){
    $('#evidenceField').hidden=false;
    e.target.elements.evidence.focus();
    return toast(T('fm_f_proof'));
  }
  f.id=f.id||crypto.randomUUID();
  f.checkedOn=today();
  if(db.factories.some(x=>x.id!==f.id&&x.company_cn===f.company_cn&&x.address_cn===f.address_cn))return toast(T('fm_same',{name:f.company_cn}));
  const index=db.factories.findIndex(x=>x.id===f.id);
  // Слияние: поля, которых нет в форме (sourceUrl, source, nameLanguage), остаются в записи.
  const before=db.factories[index];
  if(index<0)db.factories.push(f);else db.factories[index]={...before,...f};
  if(!await save(`Карточка ${f.company_cn} сохранена`)){
    if(index<0)db.factories.pop();else db.factories[index]=before;
    return;
  }
  $('#factoryDialog').close();
  renderAll();
  // Новая фабрика сразу открывается на карте: видно, где она и что дальше (поставить точку, добавить в поездку).
  if(index<0){
    openOnMap(toFactory(f.id));
    if(!coordsOf(f))setTimeout(()=>toast(T('fm_saved_hint')),400);
  }else renderNav();
};

/* ---------- Импорт CSV: только кандидаты, только со ссылкой, без дублей ---------- */
function parseCSV(text){
  const lines=text.replace(/^﻿/,'').trim().split(/\r?\n/);
  const split=s=>{
    const out=[];
    let value='',quoted=false;
    for(let i=0;i<s.length;i++){
      if(s[i]==='"'){
        if(quoted&&s[i+1]==='"'){value+='"';i++}else quoted=!quoted;
      }else if(s[i]===','&&!quoted){out.push(value);value=''}
      else value+=s[i];
    }
    out.push(value);
    return out;
  };
  const head=split(lines.shift());
  return lines.filter(Boolean).map(l=>Object.fromEntries(split(l).map((v,i)=>[head[i],v])));
}

function firstUrl(...values){
  for(const v of values){
    const match=String(v||'').match(/https?:\/\/[^\s,;]+/);
    if(match)return match[0].replace(/[).]+$/,'');
  }
  return '';
}

function mapCsvRow(x){
  const url=firstUrl(x.sourceUrl,x.source_url,x.sources,x.evidence);
  return{
    company_cn:(x.company_cn||'').trim(),
    product:x.product||[x.product_ru,x.product_cn].filter(Boolean).join(' / '),
    process:x.process||x.manufacturing_process_cn||'',
    area:db.areas.find(a=>(x.area||x.district_cn||'').includes(a.id)||(x.area||x.district_cn||'').includes(a.cn))?.id||'',
    address_cn:(x.address_cn||x.workshop_address_cn||'').trim(),
    contact:x.contact||x.public_contact||'',
    terms:x.terms||[x.min_order,x.sample,x.lead_time].filter(Boolean).join(' / '),
    status:'кандидат',
    source:x.source||'Импорт CSV',
    sourceUrl:url,
    evidence:x.evidence||x.sources||url,
    next:x.next||x.next_step||'',
    visitNotes:x.visitNotes||''
  };
}

function classifyImport(rows){
  const groups={fresh:[],exact:[],doubtful:[],noSource:[],noName:[]};
  const names=new Set(db.factories.map(f=>f.company_cn));
  const urls=new Set(db.factories.map(f=>safeUrl(f.sourceUrl)).filter(Boolean));
  const pairs=new Set(db.factories.map(f=>`${f.company_cn}|${f.address_cn}`));
  rows.forEach(r=>{
    if(!r.company_cn)return groups.noName.push(r);
    if(!r.sourceUrl)return groups.noSource.push(r);
    if(pairs.has(`${r.company_cn}|${r.address_cn}`)||urls.has(r.sourceUrl))return groups.exact.push(r);
    if(names.has(r.company_cn))return groups.doubtful.push(r);
    groups.fresh.push(r);
    names.add(r.company_cn);
    urls.add(r.sourceUrl);
    pairs.add(`${r.company_cn}|${r.address_cn}`);
  });
  return groups;
}

$('#importCsv').onchange=e=>{
  const file=e.target.files[0];
  if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{
    importRows=parseCSV(reader.result).map(mapCsvRow);
    const g=classifyImport(importRows);
    $('#importPreview').innerHTML=`<h3>Предпросмотр: ${importRows.length} строк</h3>
      <p>Новые кандидаты: ${g.fresh.length}. Точные дубли: ${g.exact.length}. Сомнительные совпадения по названию: ${g.doubtful.length}, они не объединяются автоматически. Без ссылки на источник: ${g.noSource.length}. Без названия: ${g.noName.length}.</p>
      <p class="meta">Все новые записи получат статус «кандидат», даже если в файле указано иное.</p>
      <button id="confirmImport" type="button" class="primary">Импортировать новых (${g.fresh.length})</button>`;
    $('#confirmImport').onclick=confirmImport;
  };
  reader.readAsText(file);
};

async function confirmImport(){
  const{fresh}=classifyImport(importRows);
  fresh.forEach(f=>{f.id=crypto.randomUUID();f.checkedOn=today();db.factories.push(f)});
  await save(`Импорт CSV: ${fresh.length} новых кандидатов`);
  $('#importPreview').innerHTML=`<p>Импортировано кандидатов: ${fresh.length}. Совпадения и записи без источника пропущены.</p>`;
  renderAll();
  renderNav();
}

$('#exportBtn').onclick=()=>{
  const keys=['company_cn','product','process','city','area','address_cn','lat','lng','contact','terms','status','source','sourceUrl','evidence','visitNotes','next','checkedOn'];
  const csv=[keys.join(','),...db.factories.map(f=>keys.map(k=>`"${String(f[k]??'').replaceAll('"','""')}"`).join(','))].join('\n');
  const link=Object.assign(document.createElement('a'),{href:URL.createObjectURL(new Blob([csv],{type:'text/csv'})),download:'factories-export.csv'});
  link.click();
  URL.revokeObjectURL(link.href);
};

/* ---------- План и запрос клиента ---------- */
// Рабочая инструкция администратора: на экране байера её нет (секретов в ней нет, файл сайта публичный).
const ADMIN_NOTE="Открой data/db/main.json и progress.md. Проверь после последней даты news.lastChecked первичные источники: таможню КНР, ЕЭК/Кыргызстан, власти Дунгуаня и Гуандуна, организаторов выставок и перевозчиков. Отбери только изменения, важные для закупок, фабрик, поездок или маршрута Китай → Кыргызстан. У каждой карточки сохрани ссылку, дату публикации, дату проверки, область действия и краткое влияние. Не выдавай условие перевозчика за официальное правило и не отправляй сообщения фабрикам. Затем обнови страницу сайта и кратко отчитайся.";

function renderTasks(){
  $('#adminNote').innerHTML=isAdmin()?`<article class="notice"><h3>Ежедневная задача Codex</h3><pre>${esc(ADMIN_NOTE)}</pre></article>`:'';
  $('#taskList').innerHTML=db.tasks.map(t=>`<article class="card task ${t.done?'done':''}"><b>${esc(t.week)}: ${esc(t.text)}</b>${t.result?`<p>${esc(t.result)}</p>`:''}</article>`).join('');
}

$('#areaStatusBtn').onclick=()=>$('#statusDialog').showModal();
$('#statusForm').onsubmit=async e=>{
  e.preventDefault();
  const x=Object.fromEntries(new FormData(e.target)),a=areaById(x.area);
  a.status=x.status;
  a.statusReason=x.reason;
  a.updatedAt=today();
  await save(`${a.ru}: ${STATUS_LABELS[x.status]}. ${x.reason}`);
  $('#statusDialog').close();
  renderAll();
  renderNav();
};

$('#clientForm').onsubmit=e=>{
  e.preventDefault();
  const x=Object.fromEntries(new FormData(e.target));
  if(!x.country){
    $('#requestResult').innerHTML='<h3>Укажите страну назначения</h3><p>Без страны нельзя проверить ввоз, транзит и условия перевозчика.</p>';
    return;
  }
  const words=`${x.product} ${x.specs}`.toLowerCase().split(/\s+/).filter(Boolean);
  const found=db.factories.filter(f=>words.some(w=>Object.values(f).join(' ').toLowerCase().includes(w))).slice(0,3);
  const text=`Проверь перевозку Китай → ${x.country}. Товар: ${x.product}. Состав/характеристики: ${x.specs||'уточнить'}. Количество: ${x.quantity||'уточнить'}. Маршрут и транспорт: ${x.route||'уточнить'}. Проверь вывоз из Китая, ввоз в ${x.country}${x.country==='Кыргызстан'?' с учётом правил ЕАЭС':''}, транзит, условия перевозчика, документы и актуальные официальные ссылки.`;
  $('#requestResult').innerHTML=`<h3>${found.length?'Подходящие кандидаты':'Подходящих фабрик в базе нет'}</h3>
    ${found.map(f=>`<p><b>${esc(f.company_cn)}</b> (${esc(statusInfo(f.status).label)}): ${esc(f.product)}. Спросить: ${esc(f.next||'подтвердить адрес и операции')}</p>`).join('')||'<p>Найдите кандидатов в профильном районе и добавьте их в базу.</p>'}
    <h3>Перевозка: требуется проверка</h3><textarea readonly>${esc(text)}</textarea>`;
};

/* ---------- Полезные места: отели, кафе, рынки, интересное — с фото и точкой на карте ---------- */
// значки — тонкие линии из того же набора, что и весь сайт (символы i-… в index.html), а не эмодзи
const PLACE_KINDS={
  hotel:{icon:'bed',ru:'Отель'},
  food:{icon:'cup',ru:'Кафе'},
  market:{icon:'bag',ru:'Рынок'},
  cool:{icon:'star',ru:'Интересное'},
  other:{icon:'pin',ru:'Другое'}
};
const kico=(k,size=16)=>`<svg class="icon kico" width="${size}" height="${size}" aria-hidden="true"><use href="#i-${k.icon}"/></svg>`;
const PHOTO_MAX=6;
const placeById=id=>(db.places||[]).find(x=>x.id===id);
const kindOf=p=>PLACE_KINDS[p.kind]||PLACE_KINDS.other;
const photosOn=()=>!!REMOTE?.photoUpload;
let placeKind='',placeDraft=null,placeLayer=null;
const photoCache={};   // путь → временная ссылка (на час)

// Временные ссылки на фото: просим только те, которых ещё нет, и потом ставим их в картинки на экране.
async function fillPhotos(where=box){
  const imgs=[...where.querySelectorAll('img[data-photo]')];
  const need=[...new Set(imgs.map(i=>i.dataset.photo).filter(x=>!photoCache[x]))];
  if(need.length&&photosOn()){
    try{Object.assign(photoCache,await REMOTE.photoUrls(need))}catch(e){console.warn('фото',e)}
  }
  imgs.forEach(i=>{const u=photoCache[i.dataset.photo];if(u&&i.src!==u){i.src=u;i.closest('.ph')?.classList.add('ready')}});
}
const photoImg=(path,cls='')=>`<span class="ph ${cls}"><img data-photo="${esc(path)}" alt="" loading="lazy" decoding="async"></span>`;

function placeCityName(p){const c=cityById(p.city);return c?c.ru:''}
function placeAmap(p){
  const c=coordsOf(p);
  return c?`https://uri.amap.com/marker?position=${encodeURIComponent(c[1])},${encodeURIComponent(c[0])}&name=${encodeURIComponent(p.name)}`:`https://www.amap.com/search?query=${encodeURIComponent(p.address||p.name)}`;
}

function renderPlaceKinds(){
  const all=db.places||[];
  const chip=(k,label,n)=>`<button type="button" class="kind-chip ${placeKind===k?'on':''}" data-action="place-kind" data-id="${k}" aria-pressed="${placeKind===k}">${label}${n?` <em>${n}</em>`:''}</button>`;
  $('#placeKinds').innerHTML=chip('','Все',all.length)+Object.entries(PLACE_KINDS).map(([k,v])=>chip(k,`${kico(v)}${v.ru}`,all.filter(p=>(PLACE_KINDS[p.kind]?p.kind:'other')===k).length)).join('');
}

function renderPlaces(){
  if(!$('#placeList'))return;
  renderPlaceKinds();
  const q=$('#placeSearch').value.trim().toLowerCase();
  const list=(db.places||[]).filter(p=>(!placeKind||(PLACE_KINDS[p.kind]?p.kind:'other')===placeKind)&&(!q||[p.name,p.address,p.note,p.contact,placeCityName(p)].join(' ').toLowerCase().includes(q)));
  if(!(db.places||[]).length){
    $('#placeList').innerHTML=`<article class="notice empty-places"><b>Здесь будут ваши места</b><p>Сохраните отель, где жили, вкусное кафе, рынок или красивое место — с фото и адресом. В следующий раз всё будет под рукой.</p><button type="button" class="primary" data-action="add-place">+ Добавить первое место</button></article>`;
    return;
  }
  $('#placeList').innerHTML=list.length?list.map(p=>{
    const k=kindOf(p),c=placeCityName(p),photo=(p.photos||[])[0];
    return `<article class="card place-card">
      <button type="button" class="place-open" data-action="place" data-id="${esc(p.id)}" aria-label="${esc(p.name)}">
        ${photo?photoImg(photo,'place-cover'):`<span class="ph place-cover no-photo" aria-hidden="true">${kico(k,40)}</span>`}
        <span class="place-main"><small>${kico(k,14)} ${esc(k.ru)}${c?` · ${esc(c)}`:''}${(p.photos||[]).length>1?` · фото ${(p.photos||[]).length}`:''}</small><b>${esc(p.name)}</b>${p.note?`<span class="place-note">${esc(p.note)}</span>`:''}</span>
      </button>
      <div class="actions">
        ${p.address?`<button type="button" class="mini" data-action="copy" data-text="${esc(p.address)}">Копировать адрес</button>`:''}
        <a class="button mini" href="${esc(placeAmap(p))}" target="_blank" rel="noopener">高德</a>
        <button type="button" class="mini" data-action="edit-place" data-id="${esc(p.id)}">Изменить</button>
      </div>
    </article>`;
  }).join(''):'<p class="empty">Ничего не найдено. Сбросьте поиск или выберите «Все».</p>';
  fillPhotos($('#placeList'));
}

function placePanel(p){
  const k=kindOf(p),point=coordsOf(p),c=placeCityName(p),photos=p.photos||[];
  return{
    title:p.name,
    sub:[k.ru,c].filter(Boolean).join(' · '),
    place:p.id,
    html:`${photos.length?`<div class="photo-strip">${photos.map(x=>`<button type="button" class="ph-btn" data-action="photo" data-id="${esc(x)}">${photoImg(x)}</button>`).join('')}</div>`:''}
      ${p.note?`<p class="lead place-note-full">${esc(p.note)}</p>`:''}
      <div class="group">
        <div class="row row-static"><span class="row-main"><small>Адрес</small><b class="address">${esc(p.address||'Не указан')}</b></span>${p.address?`<button type="button" class="mini" data-action="copy" data-text="${esc(p.address)}">Копировать</button>`:''}</div>
        ${p.contact?`<div class="row row-static"><span class="row-main"><small>Телефон или WeChat</small><b>${esc(p.contact)}</b></span><button type="button" class="mini" data-action="copy" data-text="${esc(p.contact)}">Копировать</button></div>`:''}
      </div>
      <div class="actions">
        ${point?'':`<button type="button" class="primary" data-action="place-point" data-id="${esc(p.id)}">Поставить точку на карте</button>`}
        <a class="button ${point?'primary':''}" href="${esc(placeAmap(p))}" target="_blank" rel="noopener">Найти в 高德</a>
        <button type="button" data-action="edit-place" data-id="${esc(p.id)}">Изменить</button>
      </div>
      ${point?`<div class="actions"><button type="button" data-action="place-point" data-id="${esc(p.id)}">Переставить точку</button></div>`:''}`
  };
}

function openPlace(id){
  const p=placeById(id);
  if(!p)return;
  showPage('map');
  clearSearchOnly();
  transient=placePanel(p);
  sheetOpen=true;
  renderBack();
  renderPanel();
  applySheet();
  renderLayers();
  const c=coordsOf(p);
  if(c)focusPoint(c,Math.max(map.getZoom(),15));
  else if(cityById(p.city))focusPoint(cityCenter(cityById(p.city)),11);
  fillPhotos($('#contextPanel'));
}
// Панель места обновляется после правки, если она сейчас открыта.
function refreshPlacePanel(id){
  if(transient?.place!==id)return;
  const p=placeById(id);
  if(!p){transient=null;renderNav();return}
  transient=placePanel(p);
  renderPanel({keepScroll:true});
  renderLayers();
  fillPhotos($('#contextPanel'));
}

// Значки мест на карте — с приближения уровня города; выбранное место видно всегда.
function renderPlacePins(){
  if(!placeLayer)return;
  placeLayer.clearLayers();
  const near=map.getZoom()>=8,sel=transient?.place;
  (db.places||[]).forEach(p=>{
    const c=coordsOf(p);
    if(!c||(!near&&p.id!==sel))return;
    const k=kindOf(p);
    const m=L.marker(c,{icon:L.divIcon({className:'place-pin-root',html:`<div class="place-pin ${p.id===sel?'selected':''}"><span>${kico(k,16)}</span>${map.getZoom()>=13||p.id===sel?`<b>${esc(p.name.length>18?p.name.slice(0,17)+'…':p.name)}</b>`:''}</div>`,iconSize:[0,0]}),title:`${k.ru}: ${p.name}`,zIndexOffset:p.id===sel?3000:1500,keyboard:true}).addTo(placeLayer);
    m.on('click',()=>{if(!pickingPoint)openPlace(p.id)});
  });
}

/* окно места */
function placeKindSeg(current){
  $('#placeKindSeg').innerHTML=Object.entries(PLACE_KINDS).map(([k,v])=>`<label><input type="radio" name="kind" value="${k}" ${k===current?'checked':''}><span><i aria-hidden="true">${kico(v,20)}</i>${esc(v.ru)}</span></label>`).join('');
}

function renderDraftPhotos(){
  const d=placeDraft,box=$('#placePhotos');
  const kept=d.photos.filter(x=>!d.remove.includes(x));
  const items=kept.map(x=>`<span class="thumb">${photoImg(x)}<button type="button" class="thumb-x" data-action="photo-del" data-id="${esc(x)}" aria-label="Убрать фото">×</button></span>`)
    .concat(d.add.map((x,i)=>`<span class="thumb"><span class="ph ready"><img src="${esc(x.url)}" alt=""></span><button type="button" class="thumb-x" data-action="photo-del-new" data-id="${i}" aria-label="Убрать фото">×</button></span>`));
  const free=PHOTO_MAX-kept.length-d.add.length;
  box.innerHTML=items.join('')+(!photosOn()?'<p class="meta">Фото можно добавлять на сайте после входа.</p>':free>0?`<label class="thumb add-photo"><input type="file" accept="image/*" multiple hidden id="placePhotoInput"><span>＋<small>Фото</small></span></label>`:'');
  const input=$('#placePhotoInput');
  if(input)input.onchange=()=>addDraftPhotos(input.files);
  fillPhotos(box);
}

// Фото уменьшаются до 1600 px по длинной стороне (JPEG): быстро грузятся даже по мобильной сети.
async function shrinkPhoto(file){
  try{
    const bmp=await createImageBitmap(file);
    const scale=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const cv=document.createElement('canvas');
    cv.width=Math.round(bmp.width*scale);cv.height=Math.round(bmp.height*scale);
    cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
    bmp.close?.();
    const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',.82));
    if(blob)return blob;
  }catch(e){console.warn('фото не уменьшено',e)}
  if(/^image\/(jpeg|png|webp)$/.test(file.type)&&file.size<=3*1024*1024)return file;
  throw Error('Это фото не получилось открыть. Попробуйте другое (JPEG или PNG).');
}

async function addDraftPhotos(files){
  const d=placeDraft;
  for(const f of [...files]){
    if(d.photos.length-d.remove.length+d.add.length>=PHOTO_MAX){toast(`Не больше ${PHOTO_MAX} фото`);break}
    try{const blob=await shrinkPhoto(f);d.add.push({blob,url:URL.createObjectURL(blob)})}
    catch(e){toast(e.message)}
  }
  renderDraftPhotos();
}

function openPlaceForm(p,preset={}){
  const form=$('#placeForm');
  form.reset();
  $('#placeTitle').textContent=p?'Место':'Новое место';
  placeKindSeg(p?.kind||preset.kind||'hotel');
  ['id','name','address','contact','note','lat','lng'].forEach(k=>{form.elements[k].value=p?.[k]??preset[k]??''});
  form.elements.city.innerHTML=$('#factoryForm').elements.city.innerHTML;
  form.elements.city.value=p?.city||preset.city||'';
  $('#placeMore').open=!!(p&&(p.lat||p.lng));
  $('#deletePlace').hidden=!p;
  (placeDraft?.add||[]).forEach(x=>URL.revokeObjectURL(x.url));
  placeDraft={photos:[...(p?.photos||[])],add:[],remove:[]};
  renderDraftPhotos();
  $('#placeDialog').showModal();
  if(!p&&!isPhone())form.elements.name.focus();
}

$('#placeForm').onsubmit=async e=>{
  e.preventDefault();
  const form=e.target,x=Object.fromEntries(new FormData(form)),d=placeDraft;
  if((x.lat||x.lng)&&!coordsOf(x))return toast('Проверьте координаты: нужны широта и долгота в пределах Китая');
  const btn=$('#placeSave');
  btn.disabled=true;
  try{
    // сначала фото: не загрузились — место не сохраняем, чтобы не потерять выбранные снимки
    const uploaded=[];
    for(let i=0;i<d.add.length;i++){
      btn.textContent=`Фото ${i+1} из ${d.add.length}…`;
      const path=await REMOTE.photoUpload(d.add[i].blob);
      photoCache[path]=d.add[i].url;
      uploaded.push(path);
    }
    btn.textContent='Сохраняю…';
    const before=placeById(x.id);
    const place={...(before||{}),id:x.id||crypto.randomUUID(),kind:PLACE_KINDS[x.kind]?x.kind:'other',name:x.name.trim(),city:x.city||'',
      address:x.address.trim(),contact:x.contact.trim(),note:x.note.trim(),lat:x.lat,lng:x.lng,
      photos:d.photos.filter(p=>!d.remove.includes(p)).concat(uploaded),updatedAt:today()};
    if(!before)place.createdAt=today();
    if(before&&(before.lat!==place.lat||before.lng!==place.lng))delete place.pointSource;
    const list=db.places;
    const index=list.findIndex(p=>p.id===place.id);
    if(index<0)list.unshift(place);else list[index]=place;
    if(!await save(`Место ${place.name} сохранено`)){
      if(index<0)list.shift();else list[index]=before;
      if(uploaded.length)REMOTE.photoRemove(uploaded).catch(()=>{});
      return;
    }
    if(d.remove.length)REMOTE.photoRemove(d.remove).catch(()=>{});
    d.add=[];
    $('#placeDialog').close();
    renderPlaces();
    if(index<0){
      openPlace(place.id);
      if(!coordsOf(place))setTimeout(()=>toast('Готово. Нажмите «Поставить точку на карте», чтобы отметить место.'),400);
    }else refreshPlacePanel(place.id);
  }catch(err){
    toast('Не сохранено: '+err.message);
  }finally{
    btn.disabled=false;
    btn.textContent='Сохранить';
  }
};

$('#deletePlace').onclick=async()=>{
  const id=$('#placeForm').elements.id.value,p=placeById(id);
  if(!p||!confirm(`Удалить место «${p.name}»? Его фото тоже удалятся.`))return;
  const before=db.places;
  db.places=db.places.filter(x=>x.id!==id);
  if(!await save(`Место удалено: ${p.name}`)){db.places=before;return}
  if((p.photos||[]).length&&photosOn())REMOTE.photoRemove(p.photos).catch(()=>{});
  $('#placeDialog').close();
  renderPlaces();
  if(transient?.place===id){transient=null;renderNav()}
};

$('#addPlace').onclick=()=>openPlaceForm(null,{city:nav.city||''});
$('#placeSearch').oninput=renderPlaces;

/* ---------- Запуск ---------- */
function fillSelects(){
  const option=a=>`<option value="${esc(a.id)}">${esc(a.ru)} · ${esc(a.cn)}</option>`;
  const byProvince=new Map();
  cities.forEach(c=>{if(!byProvince.has(c.province))byProvince.set(c.province,[]);byProvince.get(c.province).push(c)});
  $('#factoryForm').elements.city.innerHTML=`<option value="">${esc(T('fm_f_unknown'))}</option>`+[...byProvince].map(([p,list])=>`<optgroup label="${esc(nm(PROVINCES[provinceKeyByRu(p)])||p||'…')}">${list.map(c=>`<option value="${esc(c.id)}">${esc([nm(c),cnOf(c)].filter(Boolean).join(' · '))}</option>`).join('')}</optgroup>`).join('');
  $('#statusForm').elements.area.innerHTML=db.areas.map(option).join(''); // статус ведётся только у изученных районов
}

function renderAll(){
  const n={factories:db.factories.length,places:db.places.length,trips:db.visits.filter(v=>v.status!=='removed').length};
  Object.entries(n).forEach(([k,v])=>{const e=$(`[data-n="${k}"]`);e.hidden=!v;e.textContent=v});
  renderFactories();
  renderPlaces();
  renderTasks();
  renderNews();
  renderTrips();
}

// Надписи разметки — на языке приложения.
function paintText(){
  $$('[data-t]').forEach(e=>{e.textContent=T(e.dataset.t)});
  $$('[data-tp]').forEach(e=>{e.placeholder=T(e.dataset.tp);e.setAttribute('aria-label',T(e.dataset.tp))});
  $$('[data-ta]').forEach(e=>{e.setAttribute('aria-label',T(e.dataset.ta));if(e.tagName==='BUTTON')e.title=T(e.dataset.ta)});
}
async function boot(){
  paintText();
  start3d();
  const loaded=await api();
  db=loaded.data;
  box.classList.toggle('buyer',!isAdmin());
  if(loaded.db)STATE_KEY=`china-map-state-v2:${loaded.db}`;
  db.news||=[];
  db.visits||=[];
  db.logs||=[];
  db.cities||=[];
  db.places||=[];
  await loadCities();
  await loadAreas();
  fillSelects();
  const savedView=restoreState();
  syncFilterInputs();
  if(nav.level==='china')S3?.home(); // теперь известны и ваши города
  await initMap();
  if(REMOTE.contacts)REMOTE.contacts().then(x=>{contacts=x;if(!freshContacts().length)return;renderFactories();if(nav.level==='china'&&!searchQuery&&!transient){renderPanel({keepScroll:true});applySheet()}},()=>{});
  renderAll();
  renderNav();
  $('#contextPanel').classList.remove('fresh');
  if(savedView){
    map.setView([savedView.lat,savedView.lng],savedView.zoom,{animate:false});
    keepFocusVisible(false); // место могло быть сохранено при другой ширине окна
  }else moveForNav(false);
  restoreWorkPoint();
  declutterPins();
}

const ready=boot().catch(e=>{
  if(O.dead)return;
  console.error(e);
  $('#sheetTitle').textContent=T('fm_fail');
  $('#rail').hidden=true;
  $('#sheet').classList.remove('gone');
  $('#sheetSub').textContent='';
  $('#contextPanel').innerHTML=`<p>${esc(e.message)}</p><div class="actions"><button type="button" class="primary" id="retryBtn">${esc(T('fm_again'))}</button></div>`;
  $('#retryBtn').onclick=O.reload;
});

return{
  ready,
  canBack:()=>!!root.querySelector('dialog[open]')||(isPhone()&&nav.level==='china'&&sheetOpen&&!!db&&!box.classList.contains('in-page'))||box.classList.contains('in-page')||(!!db&&!!map&&(!!stack.length||!!searchQuery||!!transient||!!pickHandler||nav.level!=='china')),
  back(){
    const d=root.querySelector('dialog[open]');
    if(d)return d.close();
    if(box.classList.contains('in-page'))return showPage('map');
    if(isPhone()&&nav.level==='china'&&sheetOpen&&!transient&&!pickHandler)return setSheet(false);
    if(stack.length||searchQuery||transient||pickHandler)return goBack();
    navigate(toChina(),{record:false});
  },
  shown(){S3?.wake();if(map)onMapResize()},
  hidden(){if(watchId!=null)stopWatching();$('#locateBtn').classList.remove('on','busy')},
  debug:()=>({nav,shown3,S3,map})
};
};
