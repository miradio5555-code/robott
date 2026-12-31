// «Карта фабрик» — раздел внутри ULA Factory. Запускает js/fmap.js: root — корень раздела (Shadow DOM), REMOTE — база
// (factory-map/remote.js), O — { base, v, geo3d, scene(el,o) }. Возвращает, что нужно приложению: «назад», «раздел показали».
window.ULA.fmapApp=function(root,REMOTE,O){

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
let sheetOpen=true;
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
  const admin=isAdmin();
  if(status==='посещена лично')return{label:admin?'Посещена':'Посещена лично',cls:'green'};
  if(status==='производство подтверждено источниками')return{label:admin?'Подтверждена':'Подтверждено источниками',cls:'blue'};
  return{label:admin?'Не проверена':'Кандидат',cls:'orange'};
}

function productTerms(q){
  const key=(FINDS.find(x=>x[0]===q)?.[1]||q).toLowerCase().trim();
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
    toast('Сохранено');
    return true;
  }catch(e){
    db.logs.shift();
    toast('Не сохранено: '+e.message);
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

function navigate(next,{record=true}={}){
  const origin=searchOrigin,dive=shown3&&!flying&&next.level!=='china'?target3d(next):null;
  if(dive)flying=true;
  flat=false;
  cancelPicking();
  clearOverlayPanels();
  sheetOpen=true;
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

function goBack(){
  if(cancelPicking()){
    renderNav();
    return;
  }
  if(searchQuery||transient){
    const origin=searchOrigin;
    clearOverlayPanels();
    renderNav();
    if(origin)flyToView(origin);
    return;
  }
  const previous=stack.pop();
  if(!previous)return;
  nav=previous.nav;
  sheetOpen=true;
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
  sheetOpen=saved.sheetOpen!==false;
  filters={...filters,...saved.filters};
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
    const covered=sheetOpen?$('#sheet').offsetHeight:76+menuHeight;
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
  if(nav.level==='china')return focusBounds(provinceLayer.getBounds(),undefined,animate);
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

function sceneData(){
  const on={},cols=[],byCity=new Map(),byProv=new Map();
  const add=(map,key,n)=>map.set(key,(map.get(key)||0)+n);
  let list=db.factories.filter(listMatch);
  if(searchQuery){
    const hits=searchHits();
    list=hits.factories;
    hits.cities.forEach(c=>add(byCity,c.id,0));
    hits.areas.forEach(a=>{const id=areaCityId(a);if(cityById(id))add(byCity,id,0)});
  }else if(!filters.product&&!filters.status&&!filters.visits)cities.forEach(c=>{if(c.industries?.length||hasStudiedAreas(c.id))add(byCity,c.id,0)});
  list.forEach(f=>{const id=factoryCityId(f),key=factoryProvince(f);if(id)add(byCity,id,1);else if(key)add(byProv,key,1)});
  const most=Math.max(1,...byCity.values(),...byProv.values());
  byCity.forEach((n,id)=>{
    const c=cityById(id),key=provinceKeyByRu(c.province);
    if(n||searchQuery)on[key]=1;
    cols.push({id,kind:'city',ll:cityCenter(c).lat!=null?[cityCenter(c).lat,cityCenter(c).lng]:cityCenter(c),n,size:n?.35+.65*n/most:.12,title:c.ru,sub:'',prov:key});
  });
  byProv.forEach((n,key)=>{on[key]=1;cols.push({id:key,kind:'province',ll:provinceAnchor(key),n,size:.35+.65*n/most,title:PROVINCES[key].ru,sub:'',prov:key})});
  const first=['guangzhou','yiwu','shenzhen','dongguan','ningbo','shanghai','quanzhou'];
  const rank=c=>{const i=first.indexOf(c.id);return i<0?9:i};
  cols.sort((a,b)=>b.n-a.n||rank(a)-rank(b));
  return{on,cols:cols.slice(0,40)};
}
function sync3d(){
  const w=want3d();
  $('#dimBtn').hidden=!S3||nav.level!=='china'||!!transient;
  $('#dimBtn').textContent=w?'2D':'3D';
  $('#dimBtn').setAttribute('aria-label',w?'Плоская карта':'Объёмная карта');
  if(w){
    const d=sceneData();
    S3.set(d);
    // искали товар — камера подходит к найденным городам; поиск закрыли — снова весь Китай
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
    geo:O.geo3d,names:Object.fromEntries(Object.entries(PROVINCES).map(([k,p])=>[k,p.ru])),
    pick:(kind,id)=>{if(flying)return;kind==='city'?actions.city(id):actions.province(id)},
    tools(){const a=$('#tools').getBoundingClientRect(),b=$('#scene3d').getBoundingClientRect();return[a.left-b.left-4,a.right-b.left+4,a.top-b.top-4,a.bottom-b.top+4]},
    right:()=>isPhone()?0:$('#sheet').offsetWidth+16,
    lost:()=>{S3=null;shown3=false;flying=false;$('#scene3d').classList.add('off');$('#mapScreen').classList.remove('is3d');if(map)renderNav()}
  });
  if(!S3)return;
  S3.top(64);
  if(!only2d){shown3=true;$('#scene3d').classList.remove('off');$('#mapScreen').classList.add('is3d')}
}
$('#dimBtn').onclick=()=>{
  only2d=!(flat||only2d);flat=false;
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
const showsStreets=()=>!shown3&&(nav.level!=='china'||!!searchQuery||flat);

function syncBaseLayer(){
  if(showsStreets())baseLayer.addTo(map);
  else baseLayer.remove();
}

function provinceStyle(key){
  const selected=nav.province===key;
  if(selected&&!searchQuery)return{className:'province',color:ACCENT,weight:2,opacity:1,fillColor:ACCENT,fillOpacity:nav.level==='province'?.07:.02};
  if(showsStreets())return{className:'province',color:'#ffffff',weight:1,opacity:.9,fillColor:'#eceef2',fillOpacity:searchQuery?.2:.62};
  return{className:'province',color:'#ffffff',weight:1.2,opacity:1,fillColor:provinceHasData(key)?'#ffcdbb':'#dcdfe5',fillOpacity:1};
}

const provincesClickable=()=>nav.level==='china'||nav.level==='province';

async function initMap(){
  await O.streets;
  map=L.map($('#leafletMap'),{tapHold:false,zoomControl:false,attributionControl:false,zoomSnap:.25,minZoom:2.5,maxZoom:18}).setView([35,104],4);
  L.control.attribution({position:'topleft',prefix:false}).addTo(map);
  baseLayer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'});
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
  Object.keys(PROVINCES).forEach(key=>{
    const p=PROVINCES[key];
    if(!provinceHasData(key)){
      addPin(provinceAnchor(key),{title:p.ru,kind:'place-label',minor:true,noDot:true,label:`${p.ru} · ${p.cn}`},()=>navigate(toProvince(key)));
      return;
    }
    const count=db.factories.filter(f=>factoryProvince(f)===key&&listMatch(f)).length;
    addPin(provinceAnchor(key),{title:p.cn,sub:p.ru,count,label:`${p.ru}: ${count} фабрик`},()=>navigate(toProvince(key)));
  });
}

function renderProvincePins(){
  citiesOf(nav.province).forEach(c=>{
    const all=factoriesOfCity(c.id);
    if(!all.length&&!hasStudiedAreas(c.id)){
      addPin(cityCenter(c),{title:c.ru,kind:'place-label',minor:true,label:`${c.ru} · ${shortCn(c.cn)}: фабрик в базе нет`},()=>navigate(toCity(c.id)));
      return;
    }
    const count=all.filter(listMatch).length;
    addPin(cityCenter(c),{title:shortCn(c.cn),sub:c.ru,count,dot:STATUS_DOT[c.status],label:`${c.ru}: ${count} фабрик`},()=>navigate(toCity(c.id)));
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
    addPin(anchor,{title:`≈ ${shortName(f.company_cn)}`,kind:'factory-pin approx',selected:nav.factory===f.id,noDot:true,noLeader:true,...slot(i),label:`${f.company_cn}: точный адрес не подтверждён`},()=>navigate(toFactory(f.id)));
  });
  if(overflow){
    const rest=list.length-shown.length;
    addPin(anchor,{title:`+${rest} в списке`,kind:'factory-pin approx',noDot:true,noLeader:true,...slot(shown.length),label:`Ещё ${rest} фабрик в списке`},()=>setSheet(true));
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
      addPin([a.lat,a.lng],{title:count?`${shortCn(a.cn)} · ${count}`:shortCn(a.cn),kind:'place-label',minor:true,label:`${a.ru} ${a.cn}: ${count?`${count} фабрик`:'фабрик нет'}`},()=>navigate(toArea(a.id)));
      return;
    }
    addPin([a.lat,a.lng],{title:shortCn(a.cn),sub:noExactPoint?'показан только район':a.ru,count,dot:STATUS_DOT[a.status],selected:nav.level==='area'&&nav.area===a.id,label:`${a.ru} ${a.cn}: ${count} фабрик`},()=>navigate(toArea(a.id)));
  });
  if(!areas.length){
    addPin(cityCenter(city),{title:shortCn(city.cn),sub:city.ru,count:scope.length,selected:nav.level==='city',label:`${city.ru}: ${scope.length} фабрик`},()=>navigate(toCity(city.id)));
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
  const forArea=a=>[`a:${a.id}`,()=>({latlng:[a.lat,a.lng],title:shortCn(a.cn),sub:a.ru,go:toArea(a.id)})];
  const forCity=c=>[`c:${c.id}`,()=>({latlng:cityCenter(c),title:shortCn(c.cn),sub:c.ru,go:toCity(c.id)})];
  hits.areas.forEach(a=>put(...forArea(a),0));
  hits.cities.forEach(c=>put(...forCity(c),0));
  hits.factories.forEach(f=>{
    const a=areaOfFactory(f),c=cityById(factoryCityId(f)),key=factoryProvince(f);
    if(a)put(...forArea(a),1);
    else if(c)put(...forCity(c),1);
    else if(key)put(`p:${key}`,()=>({latlng:provinceAnchor(key),title:PROVINCES[key].cn,sub:PROVINCES[key].ru,go:toProvince(key)}),1);
  });
  return[...buckets.values()];
}

function renderSearchPins(){
  searchBuckets().forEach(b=>addPin(b.latlng,{title:b.title,sub:b.sub,count:b.count||null,label:`${b.sub}: ${b.count} фабрик`},()=>navigate(b.go)));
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
function renderCrumbs(){
  const parts=[{label:'Китай',action:'china'}];
  if(nav.province)parts.push({label:PROVINCES[nav.province].ru,action:'province',id:nav.province});
  if(nav.city)parts.push({label:cityById(nav.city).ru,action:'city',id:nav.city});
  if(nav.area)parts.push({label:shortCn(areaById(nav.area).cn),action:'area',id:nav.area});
  if(nav.level==='factory')parts.push({label:shortName(factoryById(nav.factory).company_cn),action:'factory',id:nav.factory});
  const el=$('#breadcrumbs');
  el.innerHTML=parts.map((p,i)=>`${i?'<span class="crumb-sep" aria-hidden="true">›</span>':''}<button type="button" data-action="${p.action}" data-id="${esc(p.id||'')}" ${i===parts.length-1?'aria-current="location"':''}>${esc(p.label)}</button>`).join('');
  el.scrollLeft=el.scrollWidth;
}

// низ верхней панели от верха карты: раздел стоит под шапкой приложения
const chromeBottom=()=>$('#chrome').getBoundingClientRect().bottom-$('#mapScreen').getBoundingClientRect().top;
function syncChromeHeight(){
  $('#crumbRow').hidden=nav.level==='china'&&!stack.length&&!searchQuery&&!transient&&!pickHandler;
  $('#mapScreen').style.setProperty('--chrome-bottom',`${Math.round(chromeBottom())}px`);
}

function renderBack(){
  syncChromeHeight();
  $('#backBtn').disabled=!stack.length&&!searchQuery&&!transient&&!pickHandler;
}

function renderFilterBadge(){
  const n=[filters.product,filters.status,filters.visits].filter(Boolean).length;
  const el=$('#filterCount');
  el.hidden=!n;
  el.textContent=n||'';
}

function applySheet(){
  const sheet=$('#sheet');
  sheet.classList.toggle('collapsed',!sheetOpen);
  // объёмная карта и кнопки стоят над шторкой: знаем её видимую высоту
  $('#mapScreen').style.setProperty('--sheet-h',`${sheetOpen?sheet.offsetHeight:76+(isPhone()?88:0)}px`);
  $('#sheetToggle').textContent=sheetOpen?'Свернуть':'Развернуть';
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
  syncChromeHeight();
  renderCrumbs();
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
  const sub=[String(f.product||'').split('/')[0].trim(),coordsOf(f)?'':'нет координат',extraSub].filter(Boolean).join(' · ');
  return row({action:'factory',id:f.id,title:f.company_cn,sub,badge:statusInfo(f.status)});
}

const group=(content,title)=>content?`${title?`<p class="group-title">${esc(title)}</p>`:''}<div class="group">${content}</div>`:'';
const stat=(value,label)=>`<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;

function chinaPanel(){
  const list=Object.keys(PROVINCES).filter(provinceHasData).map(key=>row({
    action:'province',id:key,title:`${PROVINCES[key].cn} ${PROVINCES[key].ru}`,
    sub:'Есть данные',count:db.factories.filter(f=>factoryProvince(f)===key&&listMatch(f)).length
  })).join('');
  const others=Object.keys(PROVINCES).filter(k=>!provinceHasData(k)).map(key=>row({action:'province',id:key,title:`${PROVINCES[key].cn} ${PROVINCES[key].ru}`})).join('');
  // Города, где сосредоточены фабрики: одно нажатие — и вы в нужном городе с районами.
  const hubs=cities.filter(c=>c.industries?.length).sort((x,y)=>factoriesOfCity(y.id).length-factoriesOfCity(x.id).length||(y.id==='dongguan')-(x.id==='dongguan')).map(c=>row({action:'city',id:c.id,title:`${shortCn(c.cn)} ${c.ru}`,sub:c.industries.join(', '),count:factoriesOfCity(c.id).length||null})).join('');
  // Что ищете: одно нажатие — и на карте встают города, где это производят.
  const finds=FINDS.filter(([,q])=>findCount(q)).map(([name,q])=>`<button type="button" class="find" data-action="find" data-id="${esc(name)}"><b>${esc(name)}</b><small>${findCount(q)}</small></button>`).join('');
  const find=finds?`<p class="group-title">${esc(T('fm_find'))}</p><div class="finds">${finds}</div>`:'';
  const all=`<details class="more"><summary>Все провинции</summary><div class="group">${others}</div></details>`;
  const mine=group(list,'Мои фабрики по провинциям');
  return{
    title:'Китай',
    sub:db.factories.length?`Ваших фабрик: ${db.factories.length}`:T(finds?'fm_sub_find':'fm_sub_pick'),
    html:(finds?find+mine+(hubs?group(hubs,'Где искать фабрики'):''):mine)+bringRow()+all
  };
}

const FINDS=[['Одежда','одежд'],['Обувь','обув'],['Мебель','мебел'],['Электроника','электрон'],['Игрушки','игруш'],['Косметика','косметик'],['Сумки и кожа','кож'],['Бытовая техника','бытовая техника'],
  ['Освещение','освещен'],['Ткани','ткан'],['Посуда','посуд'],['Упаковка','упаков'],['Инструменты','инструмент'],['Мелкий опт','мелкий опт']];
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

const APPROX_LEGEND='<p class="approx-note"><i></i>Пунктир: точный адрес не подтверждён, показан только район или город.</p>';

function provincePanel(){
  const p=PROVINCES[nav.province],all=citiesOf(nav.province);
  const hasData=c=>factoriesOfCity(c.id).length>0||hasStudiedAreas(c.id);
  const active=all.filter(hasData).map(c=>{
    const n=areasOf(c.id).length;
    return row({action:'city',id:c.id,title:`${shortCn(c.cn)} ${c.ru}`,sub:n?`Районов: ${n}`:'Фабрики в базе',count:factoriesOfCity(c.id).filter(listMatch).length});
  }).join('');
  const rest=all.filter(c=>!hasData(c)).map(c=>row({action:'city',id:c.id,title:`${shortCn(c.cn)} ${c.ru}`})).join('');
  const unassigned=db.factories.filter(f=>!factoryCityId(f)&&factoryProvince(f)===nav.province&&listMatch(f));
  const restBlock=!rest?'':active?`<details class="more"><summary>Другие города</summary><div class="group">${rest}</div></details>`:group(rest,'Города');
  const body=group(active,'Города с фабриками')+restBlock+group(unassigned.map(f=>factoryRow(f)).join(''),`Город не определён · ${unassigned.length}`);
  return{title:p.cn,sub:all.length?`${p.ru} · городов: ${all.length}`:p.ru,html:body||'<p class="empty">Для этой провинции города пока не заведены.</p>'};
}

function cityPanel(){
  const city=cityById(nav.city),all=factoriesOfCity(nav.city),list=all.filter(listMatch);
  const hidden=all.length-list.length;
  const areaCount=a=>db.factories.filter(f=>factoryAreaId(f)===a.id&&listMatch(f)).length;
  const areaRow=a=>row({action:'area',id:a.id,title:`${shortCn(a.cn)} ${a.ru}`,sub:(a.industries||[]).slice(0,2).join(', '),count:areaCount(a)||null});
  const cityAreas=areasOf(nav.city);
  const main=cityAreas.filter(a=>areaCount(a)>0||!a.ref).sort((x,y)=>areaCount(y)-areaCount(x));
  const others=cityAreas.filter(a=>!main.includes(a));
  const areaBlock=group(main.map(areaRow).join(''),'Районы с данными')
    +(!others.length?'':main.length?`<details class="more"><summary>Другие районы · ${others.length}</summary><div class="group">${others.map(areaRow).join('')}</div></details>`:group(others.map(areaRow).join(''),'Районы'));
  const rowOf=f=>factoryRow(f,areaOfFactory(f)?shortCn(areaOfFactory(f).cn):'');
  const loose=list.filter(f=>!areaOfFactory(f)),placed=list.filter(f=>areaOfFactory(f));
  const none=hidden?'<p class="empty">Фабрики скрыты фильтрами.</p>'
    :`<p class="empty">В этом городе пока нет фабрик в базе.</p><div class="actions"><button type="button" class="primary" data-action="add-factory" data-id="${esc(city.id)}">Добавить фабрику</button></div>`;
  const factoryBlock=!list.length?none
    :!cityAreas.length?group(list.map(rowOf).join(''),`Фабрики · ${list.length}`)
    :group(loose.map(rowOf).join(''),`Район не определён · ${loose.length}`)
      +(placed.length?`<details class="more"><summary>Все фабрики города · ${placed.length}</summary><div class="group">${placed.map(rowOf).join('')}</div></details>`:'');
  return{
    title:shortCn(city.cn),
    sub:[city.ru,all.length?`фабрик: ${all.length}`:'',STATUS_LABELS[city.status]||''].filter(Boolean).join(' · '),
    html:(list.length&&isAdmin()?`<div class="actions"><button type="button" class="primary" data-action="add-factory" data-id="${esc(city.id)}">+ Добавить фабрику</button></div>`:'')+areaBlock+factoryBlock+((cityAreas.length?loose:list).some(f=>!coordsOf(f))?APPROX_LEGEND:'')
  };
}

function areaPanel(){
  const a=areaById(nav.area),c=counts(a.id);
  const list=db.factories.filter(f=>factoryAreaId(f)===a.id&&listMatch(f));
  const hidden=c.found-list.length;
  const source=safeUrl(a.source);
  return{
    title:shortCn(a.cn),
    sub:`${a.ru} · ${cityById(nav.city)?.ru||''}`,
    html:`${c.found||!isAdmin()?`<div class="stats">${stat(c.found,'найдено')}${stat(c.verified,'проверено')}${stat(c.planned,'в поездке')}</div>`:''}
      <div class="chips">${(a.industries||[]).map(i=>`<span>${esc(i)}</span>`).join('')}</div>
      ${list.length?group(list.map(f=>factoryRow(f)).join(''),`Фабрики · ${list.length}`):(hidden?'<p class="empty">Фабрики скрыты фильтрами.</p>':`<p class="empty">${isAdmin()?'Здесь пока нет ваших фабрик.':'Фабрик пока нет. Нужны юрлицо, адрес цеха и подтверждение операций.'}</p><div class="actions"><button type="button" class="primary" data-action="add-factory" data-id="${esc(a.id)}">Добавить фабрику</button></div>`)}
      ${list.some(f=>!coordsOf(f))?APPROX_LEGEND:''}
      ${hidden&&list.length?`<p class="meta center">Скрыто фильтрами: ${hidden}</p>`:''}
      ${a.ref?`<p class="meta center">${(a.industries||[]).length?'Отрасли — ориентир, уточняйте у фабрики. ':''}Центр района указан примерно.</p>`:`<details class="more"><summary>Что проверить</summary><p>${esc(a.needs||'Уточнить')}</p><p class="meta">${esc(STATUS_LABELS[a.status]||'')}. Обновлено: ${esc(a.updatedAt||db.updatedAt||'')}${source?` · <a href="${esc(source)}" target="_blank" rel="noopener">Источник</a>`:''}</p></details>`}`
  };
}

function factoryPanel(){
  const f=factoryById(nav.factory),a=areaOfFactory(f),st=statusInfo(f.status),point=coordsOf(f);
  const url=safeUrl(f.sourceUrl)||safeUrl(f.evidence);
  const planned=visitFor(f.id);
  const processLabel=f.status==='кандидат'?'Заявлено в каталоге':'Подтверждённые операции';
  return{
    title:f.company_cn,
    sub:[st.label,a?shortCn(a.cn):''].filter(Boolean).join(' · '),
    html:`<p class="lead">${esc(f.product)}</p>
      <div class="badges"><span class="badge ${st.cls}">${esc(st.label)}</span>${f.source?`<span class="badge">${esc(f.source)}</span>`:''}</div>
      ${f.nameLanguage==='en'?'<p class="note">Название из каталога. Китайское юрлицо ещё не подтверждено.</p>':''}
      <div class="group">
        <div class="row row-static"><span class="row-main"><small>Адрес ${f.nameLanguage==='en'?'из каталога':''}</small><b class="address">${esc(f.address_cn||'Уточнить')}</b></span>${f.address_cn?`<button type="button" class="mini" data-action="copy" data-text="${esc(f.address_cn)}">Копировать</button>`:''}</div>
        ${f.contact&&isAdmin()?`<div class="row row-static"><span class="row-main"><small>Контакт</small><b>${esc(f.contact)}</b></span><button type="button" class="mini" data-action="copy" data-text="${esc(f.contact)}">Копировать</button></div>`:''}
        <div class="row row-static"><span class="row-main"><small>На карте</small><b>${point?(f.pointSource?'Точка поставлена вручную':'Точка по координатам'):a?'Примерно: известен только район':nav.city?'Примерно: известен только город':'Координат и района нет. Точки на карте нет.'}</b></span></div>
      </div>
      <div class="actions">
        ${point?'':`<button type="button" class="primary" data-action="place-point" data-id="${esc(f.id)}">Поставить точку на карте</button>`}
        <button type="button" ${point?'class="primary"':''} data-action="toggle-visit" data-id="${esc(f.id)}">${planned?'Убрать из поездки':'Добавить в поездку'}</button>
        <button type="button" data-action="edit" data-id="${esc(f.id)}">Изменить</button>
      </div>
      <div class="actions">
        <a class="button" href="${esc(amapUrl(f))}" target="_blank" rel="noopener">Найти в 高德</a>
        ${point?`<button type="button" data-action="place-point" data-id="${esc(f.id)}">Переставить точку</button>`:''}
        ${url?`<a class="button" href="${esc(url)}" target="_blank" rel="noopener">Источник</a>`:''}
      </div>
      <details class="more"><summary>Подробнее</summary>
        <p><b>${processLabel}:</b> ${esc(f.process||'уточнить')}</p>
        <p><b>Следующий шаг:</b> ${esc(f.next||'уточнить')}</p>
        ${f.terms?`<p><b>Условия:</b> ${esc(f.terms)}</p>`:''}
        ${f.contact&&!isAdmin()?`<p><b>Контакт:</b> ${esc(f.contact)}</p>`:''}
        <p class="meta">Проверено: ${esc(f.checkedOn||'не указано')}</p>
      </details>`
  };
}

function searchPanel(){
  const{areas,cities:foundCities,factories:list}=searchHits();
  const html=group(foundCities.map(c=>row({action:'city',id:c.id,title:`${shortCn(c.cn)} ${c.ru}`,sub:PROVINCES[provinceKeyByRu(c.province)]?.ru,count:factoriesOfCity(c.id).length||null})).join(''),`Города · ${foundCities.length}`)
    +group(areas.map(a=>row({action:'area',id:a.id,title:`${shortCn(a.cn)} ${a.ru}`,sub:(a.industries||[]).slice(0,2).join(', ')})).join(''),`Районы · ${areas.length}`)
    +group(list.map(f=>factoryRow(f)).join(''),`Фабрики · ${list.length}`);
  return{
    title:searchQuery,
    sub:`Найдено: городов ${foundCities.length}, районов ${areas.length}, фабрик ${list.length}`,
    html:html||'<p class="empty">В базе ничего не найдено. Попробуйте по-китайски, например 毛衣.</p>'
  };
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
  const html=rows.map(({f,d})=>factoryRow(f,withDistance?`${d.toFixed(1)} км по прямой`:'')).join('');
  transient={
    title,
    sub:`Найдено: ${rows.length}`,
    html:html?group(html):'<p class="empty">Совпадений с известными координатами нет. Фабрики без координат есть в поиске и в списке.</p>'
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
  copy:(_,button)=>navigator.clipboard.writeText(button.dataset.text).then(()=>toast('Скопировано'),()=>toast('Не удалось скопировать')),
  edit:id=>openFactory(factoryById(id)),
  'add-factory':id=>addFactoryHere(id),
  find:name=>{const el=$('#globalSearch');el.value=name;el.oninput({target:el})},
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
  const tab=page==='progress'||page==='request'?'more':page;
  $$('#tabbar button').forEach(b=>b.classList.toggle('active',b.dataset.page===tab));
  $('#tabbar .active')?.scrollIntoView({block:'nearest',inline:'center'});
  $$('.page.active').forEach(p=>{p.scrollTop=0});
  if(page==='news')loadDailyNews();
}
$$('#tabbar button').forEach(b=>{b.onclick=()=>showPage(b.dataset.page)});

$('#backBtn').onclick=goBack;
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
  if(query)sheetOpen=true;
  renderBack();
  renderPanel();
  applySheet();
  renderLayers();
  clearTimeout(searchFitTimer);
  if(query)searchFitTimer=setTimeout(fitSearchResults,350);
  else if(searchOrigin){
    flyToView(searchOrigin);
    searchOrigin=null;
  }
};

/* ---------- Фильтры и инструменты ---------- */
function syncFilterInputs(){
  $('#mapProduct').value=filters.product;
  $('#mapStatus').value=filters.status;
  $('#mapVisits').checked=filters.visits;
}

function filtersChanged(){
  transient=null;
  renderNav();
  persist();
}

$('#filtersBtn').onclick=()=>$('#filtersDialog').showModal();
$('#mapProduct').oninput=e=>{filters.product=e.target.value;filtersChanged()};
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
    ?L.marker([lat,lng],{icon:L.divIcon({className:'me-dot',html:'<i></i>',iconSize:[22,22]}),title:'Вы здесь',zIndexOffset:3000,keyboard:false})
    :L.circleMarker([lat,lng],{radius:8,color:'#B50919',weight:3,fillColor:'#fff',fillOpacity:1});
  dot.on('click',e=>{L.DomEvent.stop(e);openAddPopup(L.latLng(lat,lng),me?'Вы здесь':'Выбранная точка')});
  dot.addTo(workPointLayer);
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
function openAddPopup(latlng,title='Это место'){
  if(pickingPoint)return;
  const lat=+latlng.lat.toFixed(6),lng=+latlng.lng.toFixed(6);
  if(!coordsOf({lat,lng}))return toast('Эта точка вне Китая — сюда добавить нельзя');
  const box=document.createElement('div');
  box.className='add-pop';
  box.innerHTML=`<b>${esc(title)}</b><small>Добавить сюда:</small>
    <button type="button" class="primary" data-add="place"><svg class="icon"><use href="#i-pin"/></svg>Место</button>
    ${isAdmin()?'<button type="button" data-add="factory"><svg class="icon"><use href="#i-factory"/></svg>Фабрику</button>':''}`;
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
  if(!navigator.geolocation)return askForPoint('Геолокация недоступна. Нажмите точку на карте.');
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
      toast('Вы на карте. Удерживайте палец на карте, чтобы добавить место');
    }
  },err=>{
    btn.classList.remove('busy','on');
    stopWatching();
    askForPoint(err&&err.code===1?'Нет доступа к геолокации: разрешите его в настройках. Или нажмите точку на карте.':'Не удалось определить место. Нажмите точку на карте.');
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
    toast('Точка выбрана. Теперь доступно «Рядом со мной».');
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
  $('#sheetSub').textContent='Приблизьте карту и нажмите точное место фабрики';
  renderBack();
  if(isPhone())setSheet(false);
  toast('Нажмите точное место на карте. «Назад» отменит.');
  pickHandler=async e=>{
    const candidate={lat:+e.latlng.lat.toFixed(6),lng:+e.latlng.lng.toFixed(6)};
    cancelPicking();
    if(!coordsOf(candidate)){
      toast('Точка вне Китая, координаты не сохранены');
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

$('#manualPoint').onclick=()=>{closeFilters();askForPoint('Нажмите нужную точку на карте')};
$('#myLocation').onclick=()=>{closeFilters();locateMe()};
$('#locateBtn').onclick=locateMe;
$('#nearbyBtn').onclick=()=>{
  closeFilters();
  if(!workPoint)return toast('Сначала нажмите «Где я» или выберите точку на карте');
  const radius=Number($('#nearRadius').value);
  const rows=db.factories.filter(f=>coordsOf(f)&&listMatch(f)).map(f=>{
    const[lat,lng]=coordsOf(f);
    return{f,d:kmBetween(workPoint,{lat,lng})};
  }).filter(x=>x.d<=radius).sort((a,b)=>a.d-b.d);
  showMapRows(rows,`Рядом · до ${radius} км`,true);
};
$('#searchMapArea').onclick=()=>{
  closeFilters();
  const bounds=map.getBounds();
  showMapRows(db.factories.filter(f=>coordsOf(f)&&listMatch(f)&&bounds.contains(coordsOf(f))).map(f=>({f})),'В этой области');
};
$('#showVisits').onclick=()=>{
  closeFilters();
  const points=db.factories.filter(f=>visitFor(f.id)&&coordsOf(f)).map(coordsOf);
  if(!points.length)return toast('У визитов пока нет проверенных координат');
  flat=true;renderLayers();
  focusBounds(L.latLngBounds(points).pad(.1),15);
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
async function toggleVisit(id){
  const f=factoryById(id);
  if(!f)return;
  const current=visitFor(id);
  if(current){
    current.status='removed';
    await save(`Фабрика убрана из списка визитов: ${f.company_cn}`);
  }else{
    db.visits.push({id:crypto.randomUUID(),factoryId:id,status:'planned',date:today(),operations:'',next:''});
    await save(`В список визитов добавлена: ${f.company_cn}`);
  }
  renderAll();
  renderNav();
}

function amapUrl(f){
  const c=coordsOf(f);
  return c?`https://uri.amap.com/marker?position=${encodeURIComponent(c[1])},${encodeURIComponent(c[0])}&name=${encodeURIComponent(f.company_cn)}`:`https://www.amap.com/search?query=${encodeURIComponent(f.address_cn||f.company_cn)}`;
}

function renderTrips(){
  const list=db.visits.filter(v=>v.status!=='removed').map(v=>({v,f:factoryById(v.factoryId)})).filter(x=>x.f);
  $('#tripList').innerHTML=list.length?list.map(({v,f})=>{
    const area=areaOfFactory(f),navUrl=amapUrl(f);
    return `<article class="card factory-card"><div>
      <p class="meta">${v.status==='visited'?'Посещена':'Запланирована'} · ${esc(area?.ru||'район не указан')}</p>
      <h3>${esc(f.company_cn)}</h3><p>${esc(f.product)}</p>
      <p class="address">${esc(f.address_cn||'Адрес производства уточнить')}</p>
      <a class="button" href="${esc(navUrl)}" target="_blank" rel="noopener">Открыть в навигаторе</a>
    </div><div class="trip-form">
      <label>Дата визита<input type="date" data-visit-date="${esc(v.id)}" value="${esc(v.date||'')}"></label>
      <label>Статус<select data-visit-status="${esc(v.id)}"><option value="planned" ${v.status==='planned'?'selected':''}>Запланирована</option><option value="visited" ${v.status==='visited'?'selected':''}>Посещена</option></select></label>
      <label>Увиденные операции<textarea data-visit-operations="${esc(v.id)}">${esc(v.operations||'')}</textarea></label>
      <label>Следующий шаг<textarea data-visit-next="${esc(v.id)}">${esc(v.next||'')}</textarea></label>
      <div class="actions"><button type="button" class="primary" data-action="save-visit" data-id="${esc(v.id)}">Сохранить итог</button><button type="button" data-action="remove-visit" data-id="${esc(v.id)}">Убрать</button></div>
    </div></article>`;
  }).join(''):'<article class="notice"><b>Список на день пуст.</b><p>Добавьте фабрику из её карточки. Фабрики без координат тоже можно запланировать: адрес останется доступным для копирования.</p></article>';
}

async function saveVisit(id){
  const v=db.visits.find(x=>x.id===id);
  if(!v)return;
  const field=name=>$(`[data-visit-${name}="${id}"]`).value;
  v.date=field('date');
  v.status=field('status');
  v.operations=field('operations');
  v.next=field('next');
  await save('Итог визита обновлён');
  renderAll();
  renderNav();
}

async function removeVisit(id){
  const v=db.visits.find(x=>x.id===id);
  if(!v)return;
  v.status='removed';
  await save('Фабрика убрана из списка визитов');
  renderAll();
  renderNav();
}

$('#copyTripAddresses').onclick=async()=>{
  const text=db.visits.filter(v=>v.status!=='removed').map(v=>factoryById(v.factoryId)?.address_cn).filter(Boolean).join('\n');
  if(!text)return toast('В списке пока нет адресов');
  try{await navigator.clipboard.writeText(text);toast('Адреса скопированы')}catch{toast('Не удалось открыть буфер обмена')}
};

/* ---------- Фабрики ---------- */
function renderFactories(){
  const q=$('#factorySearch').value.toLowerCase(),areaId=$('#areaFilter').value,status=$('#statusFilter').value;
  const list=db.factories.filter(f=>(!q||Object.values(f).join(' ').toLowerCase().includes(q))&&(!areaId||factoryAreaId(f)===areaId)&&(!status||f.status===status));
  $('#factoryList').innerHTML=list.length?list.map(f=>{
    const area=areaOfFactory(f),st=statusInfo(f.status),planned=visitFor(f.id),url=safeUrl(f.sourceUrl)||safeUrl(f.evidence);
    return `<article class="card factory-card"><div>
      <div class="badges"><span class="badge ${st.cls}">${esc(st.label)}</span>${f.source?`<span class="badge">${esc(f.source)}</span>`:''}${coordsOf(f)?'':'<span class="badge">нет координат</span>'}</div>
      <h3>${esc(f.company_cn)}</h3><p>${esc(f.product)}</p>
      <p class="meta">${esc(area?.ru||cityById(factoryCityId(f))?.ru||'Район не указан')}${area?` · ${esc(area.cn)}`:''}</p>
      ${f.address_cn?`<p class="address">${esc(f.address_cn)}</p>`:''}
      ${f.process?`<p><b>${f.status==='кандидат'?'Заявлено в каталоге':'Подтверждено'}:</b> ${esc(f.process)}</p>`:''}
      ${f.next?`<p><b>Следующее:</b> ${esc(f.next)}</p>`:''}
      <p class="meta">${f.checkedOn?`Проверено: ${esc(f.checkedOn)}`:'Ещё не проверяли'}${url?` · <a href="${esc(url)}" target="_blank" rel="noopener">Источник</a>`:''}</p>
    </div><div class="actions column">
      <button type="button" class="primary" data-action="factory" data-id="${esc(f.id)}">Открыть на карте</button>
      <button type="button" data-action="toggle-visit" data-id="${esc(f.id)}">${planned?'Убрать из поездки':'В поездку'}</button>
      <button type="button" data-action="edit" data-id="${esc(f.id)}">Изменить</button>
      ${f.address_cn?`<button type="button" data-action="copy" data-text="${esc(f.address_cn)}">Копировать адрес</button>`:''}
    </div></article>`;
  }).join(''):'<article class="notice"><b>Подходящих фабрик пока нет.</b><p>Добавьте кандидата или импортируйте CSV через предпросмотр.</p></article>';
}
['factorySearch','areaFilter','statusFilter'].forEach(id=>{$('#'+id).oninput=renderFactories});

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
  form.elements.area.innerHTML='<option value="">Не знаю / не указан</option>'+list.map(a=>`<option value="${esc(a.id)}">${esc(a.ru)} · ${esc(shortCn(a.cn))}</option>`).join('');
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
  $('#formTitle').textContent=f?'Карточка фабрики':'Новая фабрика';
  Object.entries(f||{}).forEach(([k,v])=>{if(form.elements[k]&&k!=='city'&&k!=='area')form.elements[k].value=v});
  fillAreaSelect(f?factoryCityId(f):'',f?.area||'');
  syncEvidence();
  // Дополнительные поля раскрыты, только если в них уже что-то записано.
  $('#factoryMore').open=!!f&&['process','lat','lng','terms','visitNotes','next'].some(k=>String(f[k]??'').trim());
  $('#deleteFactory').hidden=!f;
  $('#factoryDialog').showModal();
  if(!f&&!isPhone())form.elements.company_cn.focus();
}
$('#factoryForm').elements.city.onchange=e=>fillAreaSelect(e.target.value);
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
  if((f.lat||f.lng)&&!coordsOf(f))return toast('Проверьте координаты: нужны широта и долгота в пределах Китая');
  if(f.status==='производство подтверждено источниками'&&!String(f.evidence||'').trim()){
    $('#evidenceField').hidden=false;
    e.target.elements.evidence.focus();
    return toast('Напишите, чем подтверждено, или выберите «Был(а) лично»');
  }
  f.id=f.id||crypto.randomUUID();
  f.checkedOn=today();
  if(db.factories.some(x=>x.id!==f.id&&x.company_cn===f.company_cn&&x.address_cn===f.address_cn))return toast('Дубликат по названию и адресу не сохранён');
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
  if(index<0&&isAdmin()){
    openOnMap(toFactory(f.id));
    if(!coordsOf(f))setTimeout(()=>toast('Готово. Нажмите «Поставить точку на карте», чтобы отметить место.'),400);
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
  const withAreas=cities.filter(c=>areasOf(c.id).length).sort((x,y)=>hasStudiedAreas(y.id)-hasStudiedAreas(x.id));
  const grouped=withAreas.map(c=>`<optgroup label="${esc(c.ru)} · ${esc(shortCn(c.cn))}">${areasOf(c.id).map(option).join('')}</optgroup>`).join('');
  $('#areaFilter').innerHTML='<option value="">Все районы</option>'+grouped;
  const byProvince=new Map();
  cities.forEach(c=>{if(!byProvince.has(c.province))byProvince.set(c.province,[]);byProvince.get(c.province).push(c)});
  $('#factoryForm').elements.city.innerHTML='<option value="">Не указан</option>'+[...byProvince].map(([p,list])=>`<optgroup label="${esc(p||'Другие')}">${list.map(c=>`<option value="${esc(c.id)}">${esc(c.ru)} · ${esc(shortCn(c.cn))}</option>`).join('')}</optgroup>`).join('');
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

async function boot(){
  start3d();
  const loaded=await api();
  db=loaded.data;
  box.classList.toggle('buyer',!isAdmin());
  if(isAdmin()){
    // Новые подписи — только у администратора; у байера в разметке прежние.
    $('#globalSearch').placeholder='Товар, город';
    $$('option[value="кандидат"]').forEach(o=>{o.textContent='Не проверена'});
    $$('option[value="производство подтверждено источниками"]').forEach(o=>{o.textContent=o.closest('#factoryForm')?'Подтверждена (есть источник)':'Подтверждена'});
    $$('option[value="посещена лично"]').forEach(o=>{o.textContent='Посещена'});
  }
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
  await initMap();
  if(REMOTE.contacts)REMOTE.contacts().then(x=>{contacts=x;if(freshContacts().length&&nav.level==='china'&&!searchQuery&&!transient)renderPanel({keepScroll:true})},()=>{});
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
  $('#sheetTitle').textContent='Карта не загрузилась';
  $('#sheetSub').textContent='';
  $('#contextPanel').innerHTML=`<p>${esc(e.message)}</p><div class="actions"><button type="button" class="primary" id="retryBtn">Попробовать ещё раз</button></div>`;
  $('#retryBtn').onclick=O.reload;
});

return{
  ready,
  canBack:()=>!!root.querySelector('dialog[open]')||box.classList.contains('in-page')||(!!db&&!!map&&(!!stack.length||!!searchQuery||!!transient||!!pickHandler||nav.level!=='china')),
  back(){
    const d=root.querySelector('dialog[open]');
    if(d)return d.close();
    if(box.classList.contains('in-page'))return showPage('map');
    if(stack.length||searchQuery||transient||pickHandler)return goBack();
    navigate(toChina(),{record:false});
  },
  shown(){S3?.wake();if(map)onMapResize()},
  hidden(){if(watchId!=null)stopWatching();$('#locateBtn').classList.remove('on','busy')},
  debug:()=>({nav,shown3,S3,map})
};
};
