// WhatsApp inbox. All mutations are authorized by Supabase RPCs, never by UI flags.
(function (U) {
  'use strict';
  var c=U.core, state=c.state, esc=c.esc, $=c.$;
  var policyDraft={client_numbers:[],excluded_numbers:[]};
  var ws=null, selected=null, threads=[], orders=[], quotes=[], settings={}, pairing={}, owner=false, generation=0, limit=100, messageLimit=100, busy=false, signature='', timer=null, pairTimer=null, pairLoading=false;
  var labels={
    ru:{title:'Сообщения',hint:'Вся переписка в одном месте: клиенты, поддержка, обмен и команда',all:'Все',unread:'Непрочитанные',human:'Нужен менеджер',mine:'Мои',search:'Имя или телефон',empty:'Диалогов пока нет. Входящие сообщения появятся здесь.',choose:'Выберите диалог',send:'Отправить',placeholder:'Сообщение клиенту…',take:'Взять диалог',bot:'Вернуть боту',close:'Закрыть',refresh:'Обновить',settings:'Автоматизация',enabled:'Отправка сообщений',bot_enabled:'Автоответчик',notify_new:'Новые заказы',notify_status:'Статусы заказов',notify_payment:'Изменения оплаты',language:'Язык уведомлений',template:'Шаблон статуса',tokens:'Подстановки: {order} — номер, {status} — статус.',save:'Сохранить',online:'WhatsApp подключён',offline:'Сервис недоступен или давно не обновлялся',notConfigured:'WhatsApp для этого кабинета ещё не настроен.',error:'Не удалось загрузить сообщения. Обновите страницу или проверьте подключение.',migration:'Раздел сообщений ещё не установлен в базе.',client:'Карточка клиента',related:'Связанные заказы',noOrders:'Связанных заказов пока нет.',quote:'Отправить расчёт',quoteConfirm:'Отправить клиенту расчёт по текущей сумме заказа? Подтверждение не является оплатой.',queued:'В очереди',sending:'Отправляется',sent:'Отправлено',delivered:'Доставлено',read:'Прочитано',received:'Получено',failed:'Ошибка отправки',cancelled:'Отменено',retry:'Повторить',photo:'Фото',paused:'Менеджер',auto:'Бот',closed:'Закрыт',optedOut:'Клиент отключил сообщения',assigned:'Назначено вам',other:'Назначено сотруднику',older:'Ранее',more:'Ещё диалоги',accepted:'Расчёт подтверждён',declined:'Расчёт отклонён',pending:'Ожидает подтверждения',expired:'Расчёт устарел',noWorkspace:'Сначала откройте нужный кабинет.',saved:'Сохранено',quoteSent:'Расчёт поставлен в очередь',readOnly:'Только просмотр. Для ответа откройте кабинет с правом изменения.',working:'Обработка…',photoError:'Не удалось открыть фото',writeError:'Действие не выполнено. Проверьте подключение, права и состояние заказа.'},
    en:{title:'Messages',hint:'All your conversations in one place: customers, support, exchange and team',all:'All',unread:'Unread',human:'Needs an agent',mine:'Assigned to me',search:'Name or phone',empty:'No conversations yet. Incoming messages will appear here.',choose:'Select a conversation',send:'Send',placeholder:'Message the customer…',take:'Take conversation',bot:'Return to bot',close:'Close',refresh:'Refresh',settings:'Automation',enabled:'Message sending',bot_enabled:'Automatic replies',notify_new:'New orders',notify_status:'Order status changes',notify_payment:'Payment changes',language:'Notification language',template:'Status template',tokens:'Placeholders: {order}, {status}.',save:'Save',online:'WhatsApp connected',offline:'Service offline or heartbeat expired',notConfigured:'WhatsApp has not been configured for this workspace.',error:'Could not load messages. Check your connection and refresh.',migration:'The inbox database update is not installed.',client:'Customer',related:'Related orders',noOrders:'No linked orders yet.',quote:'Send quote',quoteConfirm:'Send the current order total to this customer? Confirmation is not a payment.',queued:'Queued',sending:'Sending',sent:'Sent',delivered:'Delivered',read:'Read',received:'Received',failed:'Sending failed',cancelled:'Cancelled',retry:'Retry',photo:'Photo',paused:'Agent',auto:'Bot',closed:'Closed',optedOut:'Customer opted out',assigned:'Assigned to you',other:'Assigned to a colleague',older:'Earlier',more:'More conversations',accepted:'Quote accepted',declined:'Quote declined',pending:'Awaiting confirmation',expired:'Quote expired',noWorkspace:'Open a workspace first.',saved:'Saved',quoteSent:'Quote queued',readOnly:'Read only. Open an editable workspace to reply.',working:'Working…',photoError:'Could not open photo',writeError:'Action failed. Check connection, permissions and order status.'},
    zh:{title:'消息',hint:'所有对话集中在一处：客户、客服、换汇和团队',all:'全部',unread:'未读',human:'需要人工',mine:'我的会话',search:'姓名或电话',empty:'暂无会话，收到的消息将在此显示。',choose:'选择会话',send:'发送',placeholder:'给客户发送消息…',take:'接管会话',bot:'交回机器人',close:'关闭',refresh:'刷新',settings:'自动化',enabled:'消息发送',bot_enabled:'自动回复',notify_new:'新订单',notify_status:'订单状态',notify_payment:'付款变更',language:'通知语言',template:'状态模板',tokens:'占位符：{order} 订单号，{status} 状态。',save:'保存',online:'WhatsApp 已连接',offline:'服务离线或状态已过期',notConfigured:'此工作区尚未配置 WhatsApp。',error:'无法加载消息，请检查网络后刷新。',migration:'尚未安装消息数据库更新。',client:'客户资料',related:'关联订单',noOrders:'暂无关联订单。',quote:'发送报价',quoteConfirm:'将当前订单金额发送给客户？确认报价不代表付款。',queued:'排队中',sending:'发送中',sent:'已发送',delivered:'已送达',read:'已读',received:'已收到',failed:'发送失败',cancelled:'已取消',retry:'重试',photo:'照片',paused:'人工',auto:'机器人',closed:'已关闭',optedOut:'客户已取消订阅',assigned:'已分配给您',other:'已分配给同事',older:'更早消息',more:'更多会话',accepted:'报价已确认',declined:'报价已拒绝',pending:'等待确认',expired:'报价已过期',noWorkspace:'请先打开工作区。',saved:'已保存',quoteSent:'报价已加入队列',readOnly:'只读，请打开可编辑的工作区以回复。',working:'处理中…',photoError:'无法打开照片',writeError:'操作失败，请检查网络、权限和订单状态。'},
    vi:{title:'Tin nhắn',hint:'Mọi cuộc trò chuyện ở một nơi: khách hàng, hỗ trợ, đổi tiền và nhóm',all:'Tất cả',unread:'Chưa đọc',human:'Cần nhân viên',mine:'Của tôi',search:'Tên hoặc số điện thoại',empty:'Chưa có hội thoại. Tin nhắn mới sẽ hiện ở đây.',choose:'Chọn hội thoại',send:'Gửi',placeholder:'Nhắn cho khách…',take:'Nhận hội thoại',bot:'Chuyển lại bot',close:'Đóng',refresh:'Làm mới',settings:'Tự động hóa',enabled:'Gửi tin nhắn',bot_enabled:'Trả lời tự động',notify_new:'Đơn hàng mới',notify_status:'Trạng thái đơn',notify_payment:'Thay đổi thanh toán',language:'Ngôn ngữ thông báo',template:'Mẫu trạng thái',tokens:'Biến: {order}, {status}.',save:'Lưu',online:'WhatsApp đã kết nối',offline:'Dịch vụ ngoại tuyến hoặc hết hạn trạng thái',notConfigured:'WhatsApp chưa được cấu hình cho không gian này.',error:'Không tải được tin nhắn. Kiểm tra kết nối và làm mới.',migration:'Chưa cài bản cập nhật cơ sở dữ liệu tin nhắn.',client:'Khách hàng',related:'Đơn hàng liên quan',noOrders:'Chưa có đơn hàng liên kết.',quote:'Gửi báo giá',quoteConfirm:'Gửi tổng tiền hiện tại của đơn hàng? Xác nhận không phải thanh toán.',queued:'Đang chờ',sending:'Đang gửi',sent:'Đã gửi',delivered:'Đã giao',read:'Đã đọc',received:'Đã nhận',failed:'Gửi thất bại',cancelled:'Đã hủy',retry:'Thử lại',photo:'Ảnh',paused:'Nhân viên',auto:'Bot',closed:'Đã đóng',optedOut:'Khách đã tắt tin nhắn',assigned:'Được giao cho bạn',other:'Được giao cho đồng nghiệp',older:'Trước đó',more:'Thêm hội thoại',accepted:'Đã chấp nhận báo giá',declined:'Đã từ chối báo giá',pending:'Chờ xác nhận',expired:'Báo giá hết hạn',noWorkspace:'Hãy mở không gian làm việc trước.',saved:'Đã lưu',quoteSent:'Báo giá đã vào hàng đợi',readOnly:'Chỉ xem. Mở không gian có quyền sửa để trả lời.',working:'Đang xử lý…',photoError:'Không mở được ảnh',writeError:'Thao tác thất bại. Kiểm tra kết nối, quyền và trạng thái đơn.'}
  };
  Object.assign(labels.ru,{pairTitle:'Ваш WhatsApp',pairHelp:'Выберите подключение через QR-код или по номеру телефона.',pairConnect:'Через QR-код',pairRefresh:'Обновить QR-код',pairDisconnect:'Отключить',pairPrivate:'QR-код доступен только владельцу кабинета.',pairWait:'Готовим подключение…',pairQueued:'Запрос принят. Ожидаем сервис подключения…',pairQR:'Отсканируйте QR-код телефоном',pairExpired:'QR-код истёк. Нажмите «Обновить QR-код».',pairError:'Не удалось подготовить подключение. Повторите попытку или обратитесь к администратору.',pairOff:'WhatsApp ещё не подключён',pairConfirm:'Остановить интеграцию WhatsApp для этого кабинета? История сообщений сохранится.'});
  Object.assign(labels.en,{pairTitle:'Your WhatsApp',pairHelp:'Choose a QR code or your phone number to link WhatsApp.',pairConnect:'Use QR code',pairRefresh:'Refresh QR code',pairDisconnect:'Disconnect',pairPrivate:'Only the workspace owner can see this QR code.',pairWait:'Preparing connection…',pairQueued:'Request received. Waiting for the connection service…',pairQR:'Scan the QR code with your phone',pairExpired:'QR code expired. Refresh to get a new code.',pairError:'Could not prepare connection. Retry or contact the administrator.',pairOff:'WhatsApp is not connected yet',pairConfirm:'Stop WhatsApp integration for this workspace? Message history will be preserved.'});
  Object.assign(labels.zh,{pairTitle:'您的 WhatsApp',pairHelp:'选择扫描二维码或使用电话号码来关联 WhatsApp。',pairConnect:'使用二维码',pairRefresh:'刷新二维码',pairDisconnect:'断开连接',pairPrivate:'只有工作区所有者可以查看此二维码。',pairWait:'正在准备连接…',pairQueued:'请求已接收，正在等待连接服务…',pairQR:'请使用手机扫描二维码',pairExpired:'二维码已过期，请刷新。',pairError:'无法建立连接，请重试或联系管理员。',pairOff:'WhatsApp 尚未连接',pairConfirm:'停止此工作区的 WhatsApp 集成？消息历史将保留。'});
  Object.assign(labels.vi,{pairTitle:'WhatsApp của bạn',pairHelp:'Chọn quét mã QR hoặc dùng số điện thoại để liên kết WhatsApp.',pairConnect:'Dùng mã QR',pairRefresh:'Làm mới mã QR',pairDisconnect:'Ngắt kết nối',pairPrivate:'Chỉ chủ không gian có thể xem mã QR này.',pairWait:'Đang chuẩn bị kết nối…',pairQueued:'Đã nhận yêu cầu. Đang chờ dịch vụ kết nối…',pairQR:'Quét mã QR bằng điện thoại',pairExpired:'Mã QR hết hạn. Hãy làm mới.',pairError:'Không thể chuẩn bị kết nối. Thử lại hoặc liên hệ quản trị viên.',pairOff:'WhatsApp chưa được kết nối',pairConfirm:'Dừng tích hợp WhatsApp cho không gian này? Lịch sử tin nhắn được giữ lại.'});
  function l(k){var lang=typeof getLang==='function'?getLang():'ru';return (labels[lang]||labels.ru)[k]||k;}
  function live(){return state.me&&state.ws&&state.ws.id===ws&&state.tab==='inbox';}
  function writable(){return live()&&!state.readOnly;}
  function date(v){return v?new Date(v).toLocaleString(c.locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';}
  function button(action,text,extra){return '<button type="button" class="btn btn-ghost" data-wa-action="'+action+'" '+(extra||'')+'>'+esc(text)+'</button>';}
  function showError(e){$('#wa-feedback').textContent=e&&['42P01','PGRST205'].indexOf(e.code)>=0?l('migration'):l('error');}
  async function rpc(name,args){var r=await c.db().rpc(name,args);if(r.error)throw r.error;return r.data;}
  // ---------- вид переписки: аватар, время, галочки, дни, ссылки ----------
  function initials(t){var n=(t.display_name||'').trim();if(!n)return (t.phone||'').slice(-2);var w=n.split(/\s+/);return (w.length>1?w[0][0]+w[1][0]:n.slice(0,2)).toUpperCase();}
  function avaColor(key){var h=0;String(key||'').split('').forEach(function(ch){h=(h*31+ch.charCodeAt(0))%360;});return 'hsl('+h+' 55% 45%)';}
  function dayKey(v){var d=new Date(v);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();}
  function dayLabel(v){var d=new Date(v),now=new Date(),y=new Date(now.getTime()-86400000);
    if(dayKey(d)===dayKey(now))return l('today');if(dayKey(d)===dayKey(y))return l('yesterday');
    return d.toLocaleDateString(c.locale(),{day:'numeric',month:'long',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'});}
  function hm(v){return new Date(v).toLocaleTimeString(c.locale(),{hour:'2-digit',minute:'2-digit'});}
  function shortTime(v){if(!v)return '';var d=new Date(v),now=new Date();if(dayKey(d)===dayKey(now))return hm(v);
    if(dayKey(d)===dayKey(new Date(now.getTime()-86400000)))return l('yesterday');return d.toLocaleDateString(c.locale(),{day:'2-digit',month:'2-digit'});}
  function modePill(t){var k=t.mode==='human'?'paused':t.mode==='closed'?'closed':'auto';return '<span class="wa-pill wa-pill-'+k+'">'+esc(l(k))+'</span>';}
  // галочки как в WhatsApp: часы — в очереди, ✓ — отправлено, ✓✓ — доставлено, синие ✓✓ — прочитано
  function ticks(m){
    if(m.direction!=='out')return '';
    var one='<path d="M2 8.5l3.2 3L12 4.5"/>',two='<path d="M1 8.5l3.2 3L11 4.5"/><path d="M7.5 11.2l.3.3L14.6 4.5"/>';
    var svg=function(p){return '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';};
    if(m.state==='failed')return '<span class="wa-tick wa-tick-fail" title="'+esc(l('failed'))+'">!</span>';
    if(m.state==='cancelled')return '<span class="wa-tick" title="'+esc(l('cancelled'))+'">×</span>';
    if(m.state==='queued'||m.state==='sending')return '<span class="wa-tick" title="'+esc(l(m.state))+'">'+svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/>')+'</span>';
    return '<span class="wa-tick'+(m.state==='read'?' wa-tick-read':'')+'" title="'+esc(l(m.state))+'">'+svg(m.state==='sent'?one:two)+'</span>';
  }
  // ссылки в тексте кликабельны (только http/https), остальной текст экранирован
  function linkify(text){return esc(text).replace(/https?:\/\/[^\s<]+/g,function(u){var clean=u.replace(/[.,;:!?)]+$/,''),tail=u.slice(clean.length);return '<a href="'+clean+'" target="_blank" rel="noopener noreferrer">'+clean+'</a>'+tail;});}
  // переписка: по одному куску на сообщение — меняется только новое, экран не мигает
  function logItems(msgs){
    var out=[],prevDay='',prevDir='';
    msgs.forEach(function(m){
      var day=dayKey(m.created_at);
      if(day!==prevDay){out.push({k:'d:'+day,h:'<div class="wa-day"><span>'+esc(dayLabel(m.created_at))+'</span></div>'});prevDay=day;prevDir='';}
      var out_=m.direction==='out',cont=prevDir===m.direction;prevDir=m.direction;
      out.push({k:'m:'+(waAlias[m.id]||m.id),msg:true,h:'<article class="wa-message '+(out_?'wa-out':'wa-in')+(cont?' wa-cont':'')+(m.state==='failed'?' wa-failed':'')+'">'+
        (m.body?'<p>'+linkify(m.body)+'</p>':'')+
        (m.media_path?'<button type="button" class="wa-media" data-wa-action="photo" data-wa-media="'+esc(m.media_path)+'">'+esc(l('photo'))+'</button>':'')+
        '<span class="wa-meta">'+esc(hm(m.created_at))+(m.attempts>1&&m.state==='failed'?' · ×'+m.attempts:'')+ticks(m)+'</span>'+
        (m.local&&m.state==='failed'?U.chat.failHtml(m.id,'wa')
          :m.state==='failed'&&writable()?'<div class="wa-fail-row">'+esc(l('failed'))+' · <button type="button" class="wa-link" data-wa-action="retry" data-wa-id="'+esc(m.id)+'">'+esc(l('retry'))+'</button></div>':'')+
        '</article>'});
    });
    return out;
  }
  // ---------- отправка: сообщение видно сразу, уходит по очереди; память диалогов и недописанных ответов ----------
  var waOut={},waAlias={},waCache={},waDraft={},waPrev={},waQueue=Promise.resolve(),waN=0;
  function waSend(id,text){
    var have={};((waCache[id]||{}).msgs||[]).forEach(function(m){have[m.id]=1;});
    var it={id:'tmp'+(++waN),thread:id,ws:ws,body:text,direction:'out',state:'sending',created_at:new Date().toISOString(),local:true,have:have};
    (waOut[id]=waOut[id]||[]).push(it);paintLog(true);waEnqueue(it);
  }
  function waEnqueue(it){waQueue=waQueue.then(function(){return waDeliver(it);});}
  async function waDeliver(it){
    if(it.ws!==ws||(waOut[it.thread]||[]).indexOf(it)<0)return;
    try{
      if(it.tries){it.sent=true;await loadThread(false,it.thread);it.sent=false;if((waOut[it.thread]||[]).indexOf(it)<0)return;}   // вдруг прошлый раз дошло
      it.tries=(it.tries||0)+1;
      await rpc('wa_send',{p_thread:it.thread,p_body:it.body});
      it.sent=true;await loadThread(false,it.thread);
    }catch(err){it.sent=false;it.state='failed';paintLog(false);if(!U.chat.isNet(err))c.toast(l('writeError'),'error');}
  }
  // пришло настоящее сообщение — временная копия уходит
  function waSettle(id,msgs){
    msgs.forEach(function(m){
      if(m.direction!=='out'||waAlias[m.id])return;
      var it=(waOut[id]||[]).filter(function(x){return x.sent&&!x.have[m.id]&&x.body===m.body;})[0];
      if(it){waAlias[m.id]=it.id;waOut[id]=waOut[id].filter(function(x){return x!==it;});}
    });
  }
  function paintLog(end){
    var log=$('#wa-log'),box=waCache[selected];if(!log||!selected)return;
    var near=log.scrollHeight-log.scrollTop-log.clientHeight<90,same=log.dataset.t===selected;
    var msgs=((box&&box.msgs)||[]).concat(waOut[selected]||[]);
    var items=msgs.length?logItems(msgs):[box?{k:'none',h:'<p class="wa-empty">'+esc(l('noMessages'))+'</p>'}:{k:'wait',h:'<div class="ch-wait" aria-hidden="true"><i></i><i class="me"></i><i></i></div>'}];
    U.chat.patchLog(log,items,same&&!!box);log.dataset.t=selected;
    if(end||near||!same)log.scrollTop=log.scrollHeight;
  }
  // последние слова каждого диалога — под именем в списке
  async function loadPreviews(){
    var need=threads.slice(0,60).filter(function(t){return !waPrev[t.id]||waPrev[t.id].at!==t.last_message_at;}).map(function(t){return t.id;});
    if(!need.length)return;var g=generation;
    var r=await c.db().from('wa_messages').select('thread_id,direction,body,media_path,created_at').in('thread_id',need).order('created_at',{ascending:false}).limit(Math.min(300,need.length*6));
    if(r.error||g!==generation)return;
    var seen={};(r.data||[]).forEach(function(m){if(seen[m.thread_id])return;seen[m.thread_id]=1;waPrev[m.thread_id]={txt:(m.direction==='out'?t('ch_you')+': ':'')+(m.body?String(m.body).replace(/\s+/g,' ').slice(0,100):m.media_path?l('photo'):'')};});
    threads.forEach(function(th){if(need.indexOf(th.id)>=0)waPrev[th.id]={txt:(waPrev[th.id]||{}).txt||'',at:th.last_message_at};});
    renderList();
  }
  function threadHtml(t){
    return '<button type="button" class="wa-thread'+(t.id===selected?' selected':'')+(t.unread?' has-unread':'')+'" data-wa-thread="'+esc(t.id)+'">'+
      '<span class="wa-avatar" style="--ava:'+avaColor(t.phone)+'">'+esc(initials(t))+'</span>'+
      '<span class="wa-thread-copy"><span class="wa-thread-top"><b>'+esc(t.display_name||'+'+t.phone)+'</b><time>'+esc(shortTime(t.last_message_at))+'</time></span>'+
      '<span class="wa-thread-bottom">'+(waDraft[t.id]&&t.id!==selected?'<span class="ch-prev"><span class="ch-draft">'+esc(window.t('ch_draft'))+'</span> '+esc(waDraft[t.id].slice(0,80))+'</span>':'<span class="ch-prev">'+esc((waPrev[t.id]||{}).txt||'+'+t.phone)+'</span>')+modePill(t)+(t.unread?'<span class="wa-count">'+esc(t.unread)+'</span>':'')+'</span></span></button>';
  }
  function orderHtml(o,thread){
    var q=quotes.find(function(x){return x.order_id===o.id;});
    var st=typeof t==='function'?t('status_'+o.status):o.status;
    return '<article class="wa-order"><div class="wa-order-top"><button type="button" class="wa-order-link" data-wa-order="'+esc(o.id)+'">№'+esc(o.order_number)+'</button><span class="wa-pill">'+esc(st)+'</span></div>'+
      '<p class="wa-order-name">'+esc(o.product_ru||'')+'</p>'+
      '<div class="wa-order-sum"><b>'+esc(c.money(o.total_som))+' '+esc(o.client_currency||'')+'</b>'+(q?'<span class="wa-quote-state wa-q-'+esc(q.state)+'">'+esc(l(q.state))+'</span>':'')+'</div>'+
      (o.tracking_number?'<p class="wa-order-track">'+esc(o.tracking_number)+'</p>':'')+
      (writable()&&settings.enabled&&!thread.opted_out&&Number(o.total_som)>0&&['cancelled','delivered'].indexOf(o.status)<0?'<button type="button" class="btn btn-sm wa-quote-btn" data-wa-action="quote" data-wa-id="'+esc(o.id)+'">'+esc(l('quote'))+'</button>':'')+
      '</article>';
  }
  // ---------- быстрые ответы (файл 89): общий список кабинета; пусто — готовые по умолчанию ----------
  Object.assign(labels.ru,{qrTitle:'Быстрые ответы',qrEdit:'Изменить',qrHint:'По одному ответу в строке. Подстановки: {name} — имя клиента, {order} — номер заказа, {total} — сумма, {debt} — остаток к оплате, {link} — ссылка на заказ. Пусто — готовые ответы.',
    qrDefaults:['Здравствуйте, {name}! Чем могу помочь?','Заказ №{order}: к оплате {total}. Подтвердите, пожалуйста, и я начну закупку.','Напоминаю об оплате заказа №{order}: осталось {debt}.','Статус заказа №{order} можно смотреть по ссылке: {link}','Оплату получил, спасибо! Заказ в работе.','Товар отправлен из Китая. Сообщу, как только он прибудет.']});
  Object.assign(labels.en,{qrTitle:'Quick replies',qrEdit:'Edit',qrHint:'One reply per line. Placeholders: {name} — customer, {order} — order number, {total} — amount, {debt} — left to pay, {link} — order link. Empty — default replies.',
    qrDefaults:['Hello, {name}! How can I help?','Order #{order}: {total} to pay. Please confirm and I will start purchasing.','A reminder about order #{order}: {debt} left to pay.','You can track order #{order} here: {link}','Payment received, thank you! Your order is in progress.','Your goods have left China. I will let you know when they arrive.']});
  Object.assign(labels.zh,{qrTitle:'快捷回复',qrEdit:'编辑',qrHint:'每行一条回复。占位符：{name} 客户名，{order} 订单号，{total} 金额，{debt} 待付，{link} 订单链接。留空则使用默认回复。',
    qrDefaults:['您好，{name}！有什么可以帮您？','订单 {order}：应付 {total}。请确认，我将开始采购。','提醒您订单 {order} 还需支付 {debt}。','订单 {order} 的状态可在此查看：{link}','已收到付款，谢谢！订单处理中。','货物已从中国发出，到达后我会通知您。']});
  Object.assign(labels.vi,{qrTitle:'Trả lời nhanh',qrEdit:'Sửa',qrHint:'Mỗi dòng một câu trả lời. Biến: {name} — tên khách, {order} — số đơn, {total} — số tiền, {debt} — còn phải trả, {link} — liên kết đơn. Để trống — dùng mẫu sẵn.',
    qrDefaults:['Xin chào {name}! Tôi có thể giúp gì?','Đơn #{order}: cần thanh toán {total}. Vui lòng xác nhận để tôi bắt đầu mua hàng.','Nhắc thanh toán đơn #{order}: còn {debt}.','Theo dõi đơn #{order} tại: {link}','Đã nhận thanh toán, cảm ơn! Đơn đang được xử lý.','Hàng đã rời Trung Quốc. Tôi sẽ báo khi hàng đến.']});
  var quick=null;   // null — свои ещё не сохранены (или файла 89 нет): берём готовые
  async function loadQuick(){
    quick=null;if(!ws||!c.db())return;
    var r=await c.db().from('wa_settings').select('quick_replies').eq('workspace_id',ws).maybeSingle();
    if(!r.error&&r.data&&Array.isArray(r.data.quick_replies)&&r.data.quick_replies.length)quick=r.data.quick_replies;
  }
  function quickList(){return quick||l('qrDefaults');}
  // подставляем данные открытого диалога: имя, последний незакрытый заказ, сумма, остаток, ссылка
  function fillQuick(text){
    var th=threads.find(function(x){return x.id===selected;})||{};
    var o=orders.find(function(x){return ['cancelled','delivered'].indexOf(x.status)<0;})||orders[0];
    var full=o&&(state.orders||[]).find(function(x){return x.id===o.id;});
    var money=function(v){return c.money(v)+' '+(o.client_currency||'');};
    var val={name:th.display_name||'',order:o?o.order_number:'—',total:o?money(o.total_som):'—',debt:o?money(Math.max(0,Number(o.total_som||0)-Number(o.paid_amount||0))):'—',link:(full&&c.clientUrl(full))||'—'};
    return text.replace(/\{(name|order|total|debt|link)\}/g,function(_,k){return val[k];}).replace(/,\s*!/,'!').replace(/\s{2,}/g,' ').trim();
  }
  function renderQuick(){
    $('#wa-qr-list').innerHTML=quickList().map(function(q,i){return '<button type="button" class="wa-qr-item" data-wa-qr="'+i+'">'+esc(fillQuick(q))+'</button>';}).join('');
    $('#wa-qr-edit').hidden=!owner||state.readOnly;
  }
  function toggleQuick(open){var pop=$('#wa-qr-pop');open=open===undefined?pop.hidden:open;if(open)renderQuick();pop.hidden=!open;$('#wa-qr-btn').setAttribute('aria-expanded',String(open));}
  // телефон: открытый диалог — на весь экран, как остальные чаты
  function waFull(){var on=!!selected&&state.tab==='inbox'&&matchMedia('(max-width:760px)').matches;document.body.classList.toggle('wa-in',on);if(U.chat)U.chat.fitScreen();return on;}
  function showInfo(on){$('#wa-layout').classList.toggle('show-info',on);}
  function back(){if($('#wa-layout').classList.contains('show-info')){showInfo(false);return;}if(matchMedia('(max-width:760px)').matches)setTimeout(function(){$('#wa-layout').scrollIntoView({block:'start'});},0);keepDraft();selected=null;signature='';$('#wa-layout').classList.remove('has-chat');$('#wa-conversation').hidden=true;$('#wa-info').hidden=true;$('#wa-select-empty').hidden=false;waFull();renderList();}
  Object.assign(labels.ru,{today:'Сегодня',yesterday:'Вчера',back:'Назад к диалогам',openWa:'Открыть в WhatsApp',copyPhone:'Скопировать номер',phoneCopied:'Номер скопирован',sendOff:'Отправка выключена. Включите её в «Автоматизации».',noMessages:'Сообщений пока нет.',moreActions:'Ещё действия',enterHint:'Enter — отправить, Shift+Enter — новая строка'});
  Object.assign(labels.en,{today:'Today',yesterday:'Yesterday',back:'Back to conversations',openWa:'Open in WhatsApp',copyPhone:'Copy number',phoneCopied:'Number copied',sendOff:'Sending is off. Turn it on in Automation.',noMessages:'No messages yet.',moreActions:'More actions',enterHint:'Enter to send, Shift+Enter for a new line'});
  Object.assign(labels.zh,{today:'今天',yesterday:'昨天',back:'返回会话列表',openWa:'在 WhatsApp 中打开',copyPhone:'复制号码',phoneCopied:'号码已复制',sendOff:'消息发送已关闭，请在“自动化”中开启。',noMessages:'暂无消息。',moreActions:'更多操作',enterHint:'Enter 发送，Shift+Enter 换行'});
  Object.assign(labels.vi,{today:'Hôm nay',yesterday:'Hôm qua',back:'Quay lại danh sách',openWa:'Mở trong WhatsApp',copyPhone:'Sao chép số',phoneCopied:'Đã sao chép số',sendOff:'Đã tắt gửi tin. Bật lại trong Tự động hóa.',noMessages:'Chưa có tin nhắn.',moreActions:'Thêm thao tác',enterHint:'Enter để gửi, Shift+Enter để xuống dòng'});
  function renderList(){
    var q=$('#wa-search').value.trim().toLowerCase(),f=$('#wa-filter').value;
    var rows=threads.filter(function(t){return (!q||(t.display_name+' '+t.phone).toLowerCase().indexOf(q)>=0)&&(f!=='unread'||t.unread>0)&&(f!=='human'||t.mode==='human')&&(f!=='mine'||t.assigned_to===state.me.id);});
    // непрочитанные — наверху, внутри групп порядок прежний (свежие выше)
    var top=function(t){return t.unread>0||t.id===selected;};   // открытый диалог не прыгает вниз, когда его прочитали
    rows=rows.filter(top).concat(rows.filter(function(t){return !top(t);}));
    U.chat.patchLog($('#wa-list'),rows.length?rows.map(function(t){return {k:t.id,h:threadHtml(t)};}):[{k:'none',h:'<p class="wa-empty">'+esc(l('empty'))+'</p>'}],false);
    paintChips();if(U.msghub)U.msghub.paint();
    $('#wa-more').hidden=threads.length<limit;
  }
  // фильтр — кнопками в ряд (Все · Непрочитанные · Нужен менеджер · Мои); <select> остаётся скрытым источником значения
  function paintChips(){var box=$('#wa-chips');if(!box)return;var f=$('#wa-filter').value;
    box.innerHTML=['all','unread','human','mine'].map(function(k){var n=k==='unread'?threads.filter(function(t){return t.unread>0;}).length:0;
      return '<button type="button" class="wa-chip'+(f===k?' on':'')+'" data-wa-f="'+k+'" aria-pressed="'+(f===k)+'">'+esc(l(k))+(n?' <b>'+n+'</b>':'')+'</button>';}).join('');}
  function unreadTotal(){return threads.reduce(function(n,t){return n+(Number(t.unread)||0);},0);}
  function connection(){
    var on=settings.connection_ok&&settings.last_heartbeat&&Date.now()-new Date(settings.last_heartbeat).getTime()<120000;
    $('#wa-connection').textContent=!settings.workspace_id?l('notConfigured'):on?l('online'):l('offline');$('#wa-connection').classList.toggle('wa-online',!!on);
    // не подключён и диалогов нет — вместо пустой таблицы понятная карточка (владельцу — подключить выше, сотруднику — попросить владельца)
    var off=!on&&!threads.length;$('#wa-layout').hidden=off;$('#wa-off').hidden=!off;$('#wa-connection').hidden=off||(owner&&!state.readOnly);   // владельцу состояние видно в блоке «Ваш WhatsApp»

    $('#wa-off-text').textContent=t(owner&&!state.readOnly?'mh_wa_off_owner':'mh_wa_off_staff');
  }
  Object.assign(labels.ru,{"pairCodeReady": "Введите код в WhatsApp", "pairPhone": "По номеру телефона", "pairPhoneLabel": "Ваш номер WhatsApp с кодом страны", "pairGetCode": "Получить код", "pairCodeHelp": "На телефоне: WhatsApp → Связанные устройства → Привязка устройства → Привязка по номеру телефона. Введите этот код. Это не SMS.", "pairCodeExpired": "Код истёк. Запросите новый.", "pairInvalidPhone": "Введите номер с кодом страны, например +996…", "pairRateLimit": "Подождите минуту перед повторным запросом кода.", "pairCodePrivate": "Код виден только владельцу. Никому его не сообщайте."});
  Object.assign(labels.en,{"pairCodeReady": "Enter the code in WhatsApp", "pairPhone": "Use phone number", "pairPhoneLabel": "Your WhatsApp number including country code", "pairGetCode": "Get code", "pairCodeHelp": "On your phone: WhatsApp → Linked devices → Link a device → Link with phone number. Enter this code. It is not an SMS.", "pairCodeExpired": "Code expired. Request a new one.", "pairInvalidPhone": "Enter your number including country code, e.g. +996…", "pairRateLimit": "Wait one minute before requesting another code.", "pairCodePrivate": "Only the owner can see this code. Do not share it."});
  Object.assign(labels.zh,{"pairCodeReady": "在 WhatsApp 中输入代码", "pairPhone": "使用电话号码", "pairPhoneLabel": "您的 WhatsApp 号码（含国家代码）", "pairGetCode": "获取代码", "pairCodeHelp": "手机上：WhatsApp → 已关联的设备 → 关联设备 → 使用电话号码关联。输入此代码；这不是短信验证码。", "pairCodeExpired": "代码已过期，请重新获取。", "pairInvalidPhone": "请输入含国家代码的号码，例如 +996…", "pairRateLimit": "请等待一分钟后再获取代码。", "pairCodePrivate": "只有所有者可见此代码，请勿分享。"});
  Object.assign(labels.vi,{"pairCodeReady": "Nhập mã trong WhatsApp", "pairPhone": "Dùng số điện thoại", "pairPhoneLabel": "Số WhatsApp của bạn gồm mã quốc gia", "pairGetCode": "Lấy mã", "pairCodeHelp": "Trên điện thoại: WhatsApp → Thiết bị liên kết → Liên kết thiết bị → Liên kết bằng số điện thoại. Nhập mã này. Đây không phải SMS.", "pairCodeExpired": "Mã đã hết hạn. Hãy lấy mã mới.", "pairInvalidPhone": "Nhập số gồm mã quốc gia, ví dụ +996…", "pairRateLimit": "Đợi một phút trước khi lấy mã mới.", "pairCodePrivate": "Chỉ chủ sở hữu thấy mã này. Không chia sẻ mã."});
  Object.assign(labels.ru,{"pairNetwork": "Нет устойчивой связи сервиса с WhatsApp или базой. Подождите и повторите попытку.", "pairPhoneFailed": "WhatsApp не выдал код привязки. Проверьте номер и повторите попытку или используйте QR-код.", "pairProviderRate": "WhatsApp ограничил частоту запросов. Подождите перед новой попыткой.", "pairLicense": "Сервис подключения недоступен: требуется проверка лицензии или лимита номеров."});
  Object.assign(labels.en,{"pairNetwork": "The service cannot reliably reach WhatsApp or the database. Wait and try again.", "pairPhoneFailed": "WhatsApp did not issue a link code. Check your number and retry, or use a QR code.", "pairProviderRate": "WhatsApp limited the request rate. Wait before trying again.", "pairLicense": "Connection service unavailable: check the license or number limit."});
  Object.assign(labels.zh,{"pairNetwork": "服务无法稳定连接 WhatsApp 或数据库。请稍后重试。", "pairPhoneFailed": "WhatsApp 未提供关联代码。请检查号码并重试，或使用二维码。", "pairProviderRate": "WhatsApp 限制了请求频率，请稍后重试。", "pairLicense": "连接服务不可用，请检查许可证或号码数量限制。"});
  Object.assign(labels.vi,{"pairNetwork": "Dịch vụ không thể kết nối ổn định với WhatsApp hoặc cơ sở dữ liệu. Đợi và thử lại.", "pairPhoneFailed": "WhatsApp không cấp mã liên kết. Kiểm tra số và thử lại hoặc dùng mã QR.", "pairProviderRate": "WhatsApp giới hạn tần suất yêu cầu. Đợi trước khi thử lại.", "pairLicense": "Dịch vụ kết nối không khả dụng: kiểm tra giấy phép hoặc giới hạn số."});
  Object.assign(labels.ru,{pairCopy:'Копировать код',pairCopied:'Код скопирован',pairCopyFailed:'Не удалось скопировать. Выделите код и скопируйте вручную.'});
  Object.assign(labels.en,{pairCopy:'Copy code',pairCopied:'Code copied',pairCopyFailed:'Could not copy. Select the code and copy it manually.'});
  Object.assign(labels.zh,{pairCopy:'复制代码',pairCopied:'代码已复制',pairCopyFailed:'无法复制，请选中代码并手动复制。'});
  Object.assign(labels.vi,{pairCopy:'Sao chép mã',pairCopied:'Đã sao chép mã',pairCopyFailed:'Không thể sao chép. Chọn mã và sao chép thủ công.'});
  async function copyPairCode(){
    if(!live()||!owner||state.readOnly||pairing.state!=='code'||!pairing.code_expires_at||new Date(pairing.code_expires_at).getTime()<=Date.now())return;
    var code=pairing.pairing_code||'';
    if(!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(code))return;
    var id=ws,g=generation;
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(code);
      else{
        var input=document.createElement('textarea');input.value=code;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);
        try{input.select();input.setSelectionRange(0,code.length);if(!document.execCommand('copy'))throw new Error('copy_failed');}
        finally{input.remove();}
      }
      if(id===ws&&g===generation)c.toast(l('pairCopied'),'ok');
    }catch(err){if(id===ws&&g===generation)c.toast(l('pairCopyFailed'),'error');}
  }
  function renderPairing(){
    $('#wa-pairing').hidden=!owner||state.readOnly;
    $('#wa-pairing').classList.toggle('is-connected',pairing.state==='connected');
    var status=pairing.state||'disconnected',pending=['queued','starting','disconnecting'].indexOf(status)>=0;
    var valid=status==='qr'&&pairing.qr_expires_at&&new Date(pairing.qr_expires_at).getTime()>Date.now()&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(pairing.qr||'');
    $('#wa-pair-state').textContent=l(status==='connected'?(settings.connection_ok?'online':'offline'):status==='queued'?'pairQueued':pending?'pairWait':status==='qr'?(valid?'pairQR':'pairExpired'):status==='error'?'pairError':'pairOff');
    var codeValid=status==='code'&&pairing.code_expires_at&&new Date(pairing.code_expires_at).getTime()>Date.now()&&/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(pairing.pairing_code||'');
    $('#wa-code-wrap').hidden=!codeValid;$('#wa-phone-code').textContent=codeValid?pairing.pairing_code:'';
    if(status==='code')$('#wa-pair-state').textContent=codeValid?l('pairCodeReady'):l('pairCodeExpired');
    var failureLabel={network_error:'pairNetwork',phone_link_failed:'pairPhoneFailed',provider_rate_limit:'pairProviderRate',license_or_instance_limit:'pairLicense'}[pairing.error_code];
    if(status==='error'&&failureLabel)$('#wa-pair-state').textContent=l(failureLabel);
    if(pairing.error_code==='code_expired')$('#wa-pair-state').textContent=l('pairCodeExpired');
    $('#wa-phone-toggle').hidden=pending||status==='connected';
    $('#wa-phone-submit').disabled=busy||pending||!!(pairing.requested_at&&Date.now()-new Date(pairing.requested_at).getTime()<60000);
    if(status==='connected'){$('#wa-phone-form').hidden=true;$('#wa-phone-number').value='';}
    $('#wa-qr-wrap').hidden=!valid;$('#wa-qr').src=valid?pairing.qr:'';
    $('#wa-connect').hidden=status==='connected'||pending||status==='qr'||status==='code';
    $('#wa-pair-refresh').hidden=pending||(status==='connected'&&settings.connection_ok)||status==='disconnected';
    $('#wa-disconnect').hidden=status==='disconnected'||status==='disconnecting';
  }
  function acceptPairing(next){
    if((next.request_seq||0)<(pairing.request_seq||0))return;
    if(next.request_seq===pairing.request_seq&&next.updated_at&&pairing.updated_at&&next.updated_at<pairing.updated_at)return;
    pairing=next;
  }
  async function fastPairing(){
    if(!live()||!owner||pairLoading||document.visibilityState!=='visible'||['queued','starting','qr','code','disconnecting'].indexOf(pairing.state)<0)return;
    pairLoading=true;var id=ws,g=generation;
    try{
      var result=await c.db().from('wa_pairing').select('*').eq('workspace_id',id).maybeSingle();
      if(g!==generation||!live()||ws!==id||result.error)return;
      var previous=pairing.state;acceptPairing(result.data||{});
      if(previous!=='connected'&&pairing.state==='connected'){settings.connection_ok=true;settings.last_heartbeat=new Date().toISOString();connection();}
      renderPairing();
    }finally{pairLoading=false;}
  }
  async function requestPair(action){
    if(!owner||!writable()||busy)return;
    if(action==='disconnect'&&!window.confirm(l('pairConfirm')))return;
    busy=true;['wa-connect','wa-pair-refresh','wa-disconnect'].forEach(function(id){$('#'+id).disabled=true;});
    try{await rpc('wa_request_connection',{p_workspace:ws,p_action:action});await load();}
    catch(e){if(U.plans&&U.plans.fromError(e))return;c.toast(l('pairError'),'error');}
    finally{busy=false;['wa-connect','wa-pair-refresh','wa-disconnect'].forEach(function(id){$('#'+id).disabled=false;});}
  }
  async function requestPhone(e){
    e.preventDefault();if(!owner||!writable()||busy)return;
    var phone=$('#wa-phone-number').value.replace(/[\s().+\-]/g,'');
    if(!/^[1-9][0-9]{8,14}$/.test(phone)){c.toast(l('pairInvalidPhone'),'error');return;}
    var w=ws,g=generation;busy=true;$('#wa-phone-submit').disabled=true;
    try{await rpc('wa_request_phone',{p_workspace:w,p_phone:phone});if(w!==ws||g!==generation)return;$('#wa-phone-number').value='';await load();}
    catch(err){if(U.plans&&U.plans.fromError(err))return;if(w===ws)c.toast(l(String(err.message||err).indexOf('rate_limit')>=0?'pairRateLimit':'pairError'),'error');}
    finally{busy=false;if(w===ws)renderPairing();}
  }
  async function load(){
    if(!live())return;
    var g=generation,w=ws;
    var results=await Promise.all([c.db().from('wa_threads').select('*').eq('workspace_id',w).order('last_message_at',{ascending:false}).limit(limit),(owner?c.db().rpc('wa_settings_owner',{p_workspace:w}):c.db().from('wa_settings').select('workspace_id,enabled,bot_enabled,notify_new,notify_status,notify_payment,language,status_template,last_heartbeat,connection_ok').eq('workspace_id',w).maybeSingle()),owner?c.db().from('wa_pairing').select('*').eq('workspace_id',w).maybeSingle():Promise.resolve({data:null})]);
    if(g!==generation||!live())return;
    if(results[0].error||results[1].error||results[2].error){showError(results[0].error||results[1].error||results[2].error);return;}
    threads=results[0].data||[];settings=results[1].data||{};acceptPairing(results[2].data||{});$('#wa-feedback').textContent='';renderList();connection();renderPairing();loadPreviews().catch(function(){/* список и без них понятен */});
    if(selected)await loadThread(false);
  }
  async function loadThread(read,which){
    var id=which||selected;if(!id||!live())return;var g=generation;
    var results=await Promise.all([c.db().from('wa_messages').select('*').eq('thread_id',id).order('created_at',{ascending:false}).limit(messageLimit),c.db().from('wa_thread_orders').select('order_id').eq('thread_id',id).limit(100),c.db().from('wa_quotes').select('*').eq('thread_id',id).order('created_at',{ascending:false}).limit(30)]);
    if(g!==generation||!live())return;
    var err=results.filter(function(r){return r.error;})[0];if(err){if(which)throw err.error;showError(err.error);return;}
    var ids=(results[1].data||[]).map(function(x){return x.order_id;});
    var or=ids.length?await c.db().from('orders').select('id,order_number,client_name,product_ru,status,total_som,paid_amount,client_currency,tracking_number').eq('workspace_id',ws).in('id',ids).order('created_at',{ascending:false}):{data:[]};
    if(g!==generation||!live())return;if(or.error){if(which)throw or.error;showError(or.error);return;}
    waCache[id]={msgs:(results[0].data||[]).slice().reverse(),quotes:results[2].data||[],orders:or.data||[],more:(results[0].data||[]).length>=messageLimit};
    waSettle(id,waCache[id].msgs);
    if(id!==selected)return;
    paintThread(read);
    var th=threads.find(function(t){return t.id===id;});
    if(read&&writable()&&th){await rpc('wa_thread_action',{p_thread:id,p_action:'read'});th.unread=0;renderList();}
  }
  // открытый диалог на экране — из памяти сразу, потом то же самое со свежими данными
  function paintThread(end){
    var id=selected,box=waCache[id]||{msgs:[],quotes:[],orders:[]};quotes=box.quotes;orders=box.orders;
    var thread=threads.find(function(t){return t.id===id;});if(!thread)return;
    $('#wa-conversation').hidden=false;$('#wa-select-empty').hidden=true;$('#wa-layout').classList.add('has-chat');$('#wa-info').hidden=false;
    var name=thread.display_name||'+'+thread.phone,pill=modePill(thread);
    $('#wa-name').textContent=name;$('#wa-phone').textContent='+'+thread.phone;
    ['#wa-head-ava','#wa-info-ava'].forEach(function(sel){var el=$(sel);el.textContent=initials(thread);el.style.setProperty('--ava',avaColor(thread.phone));});
    $('#wa-owner').innerHTML=pill+(thread.opted_out?'<span class="wa-pill wa-pill-warn">'+esc(l('optedOut'))+'</span>':'')+(thread.assigned_to?'<span class="wa-pill">'+esc(l(thread.assigned_to===state.me.id?'assigned':'other'))+'</span>':'');
    $('#wa-info-name').textContent=name;$('#wa-info-phone').textContent='+'+thread.phone;$('#wa-info-wa').href='https://wa.me/'+encodeURIComponent(thread.phone);
    // одна главная кнопка по состоянию: бот ведёт → «Взять диалог»; ведёт человек → «Вернуть боту»; закрыт → «Взять диалог»
    var mine=thread.mode==='human';
    $('#wa-act-take').hidden=mine;$('#wa-act-bot').hidden=!mine;$('#wa-act-close').hidden=thread.mode==='closed';
    $('#wa-act-take').classList.toggle('btn-primary',!mine);$('#wa-act-bot').classList.toggle('btn-primary',false);
    var canSend=writable()&&!thread.opted_out&&settings.enabled;
    $('#wa-composer').hidden=!canSend;$('#wa-actions').hidden=!writable();
    $('#wa-no-send').hidden=canSend;$('#wa-no-send').textContent=!writable()?l('readOnly'):thread.opted_out?l('optedOut'):l('sendOff');
    $('#wa-mark-client').hidden=!owner||((settings.client_numbers||[]).indexOf(thread.phone)>=0&&(settings.excluded_numbers||[]).indexOf(thread.phone)<0);
    $('#wa-exclude-contact').hidden=!owner||(settings.excluded_numbers||[]).indexOf(thread.phone)>=0;
    $('#wa-more-menu').hidden=$('#wa-mark-client').hidden&&$('#wa-exclude-contact').hidden;
    $('#wa-older').hidden=!box.more;
    paintLog(end);
    var sig=JSON.stringify([id,quotes,orders,canSend]);
    if(sig!==signature){signature=sig;
      $('#wa-info-count').textContent=orders.length?String(orders.length):'';
      $('#wa-orders').innerHTML=orders.length?orders.map(function(o){return orderHtml(o,thread);}).join(''):'<p class="wa-empty">'+esc(l('noOrders'))+'</p>';
    }
  }
  Object.assign(labels.ru,{"audience": "Кому отвечает бот", "newPolicy": "Новые номера", "newFirst": "Отвечать новым номерам и добавлять в клиенты", "newCommand": "Только после команды о покупке", "newNone": "Только существующим клиентам", "clientsList": "Номера клиентов", "excludeList": "Никогда не отвечать автоматически (родные, знакомые)", "phoneListHelp": "Номер с кодом страны, каждый с новой строки. Исключения важнее списка клиентов. Старые диалоги сами по себе не считаются клиентами.", "newHelp": "Новый номер — тот, которого ещё нет в разделе сообщений этого кабинета. Новый знакомый тоже получит ответ, если его нет в исключениях.", "welcomeText": "Приветствие при первом обращении", "deliveryText": "Ответ о доставке", "conditionsText": "Ответ об условиях работы", "customHelp": "Пустое поле — стандартный ответ. {business} — название вашего бизнеса. Для остановки автоответов номер нужно добавить в исключения.", "markClient": "Это клиент", "excludeContact": "Не отвечать этому номеру", "contactSaved": "Правило для номера сохранено"});
  Object.assign(labels.en,{"audience": "Who the bot replies to", "newPolicy": "New numbers", "newFirst": "Reply to new numbers and add as customers", "newCommand": "Only after a purchase request", "newNone": "Existing customers only", "clientsList": "Customer numbers", "excludeList": "Never auto-reply (family and personal contacts)", "phoneListHelp": "One number per line, including country code. Exclusions override customers. Old conversations alone do not count as customers.", "newHelp": "New means no previous conversation in this workspace inbox. A new personal contact will also receive a reply unless excluded.", "welcomeText": "First-contact greeting", "deliveryText": "Delivery reply", "conditionsText": "Business terms reply", "customHelp": "Leave blank for the default reply. {business} inserts your business name. To stop automatic replies, add the number to exclusions.", "markClient": "Mark as customer", "excludeContact": "Do not auto-reply", "contactSaved": "Contact rule saved"});
  Object.assign(labels.zh,{"audience": "机器人回复对象", "newPolicy": "新号码", "newFirst": "回复新号码并添加为客户", "newCommand": "仅在提出购买请求后回复", "newNone": "仅现有客户", "clientsList": "客户号码", "excludeList": "从不自动回复（亲友）", "phoneListHelp": "每行一个含国家代码的号码。排除列表优先于客户列表。已有对话本身不代表客户。", "newHelp": "新号码是此工作区收件箱中尚无对话的号码。未被排除的新朋友也会收到回复。", "welcomeText": "首次联系欢迎语", "deliveryText": "配送说明", "conditionsText": "业务条件说明", "customHelp": "留空使用默认回复。{business} 为业务名称。停止自动回复请将号码加入排除列表。", "markClient": "标记为客户", "excludeContact": "不自动回复此号码", "contactSaved": "号码规则已保存"});
  Object.assign(labels.vi,{"audience": "Đối tượng bot trả lời", "newPolicy": "Số mới", "newFirst": "Trả lời số mới và thêm làm khách hàng", "newCommand": "Chỉ sau yêu cầu mua hàng", "newNone": "Chỉ khách hàng hiện tại", "clientsList": "Số khách hàng", "excludeList": "Không bao giờ tự trả lời (người thân, bạn bè)", "phoneListHelp": "Mỗi dòng một số gồm mã quốc gia. Danh sách loại trừ được ưu tiên. Hội thoại cũ không tự được coi là khách hàng.", "newHelp": "Số mới chưa có hội thoại trong hộp thư không gian này. Người quen mới cũng sẽ được trả lời nếu chưa bị loại trừ.", "welcomeText": "Lời chào lần đầu", "deliveryText": "Trả lời về vận chuyển", "conditionsText": "Trả lời về điều kiện làm việc", "customHelp": "Để trống để dùng mặc định. {business} là tên doanh nghiệp. Muốn dừng trả lời tự động hãy thêm số vào danh sách loại trừ.", "markClient": "Đánh dấu khách hàng", "excludeContact": "Không tự trả lời số này", "contactSaved": "Đã lưu quy tắc số"});
  function renderSettings(){
    $('#wa-settings').hidden=!owner||state.readOnly;$('#wa-gear').hidden=!owner||state.readOnly;
    ['enabled','bot_enabled','notify_new','notify_status','notify_payment'].forEach(function(k){$('#wa-setting-'+k).checked=!!settings[k];});
    $('#wa-setting-new_contact_policy').value=settings.new_contact_policy||'first';
    ['client_numbers','excluded_numbers'].forEach(function(k){policyDraft[k]=(settings[k]||[]).slice();$('#wa-setting-'+k).value=policyDraft[k].join('\n');});
    ['welcome_message','delivery_message','conditions_message'].forEach(function(k){$('#wa-setting-'+k).value=settings[k]||'';});
    $('#wa-setting-quick').value=(quick||[]).join('\n');$('#wa-setting-language').value=settings.language||'ru';$('#wa-setting-template').value=settings.status_template||'ULA Factory · №{order}: {status}';
  }
  async function select(id){keepDraft();selected=id;messageLimit=100;signature='';$('#wa-compose-text').value=waDraft[id]||'';$('#wa-compose-text').style.height='';renderList();paintThread(true);showInfo(false);if(waFull()&&c.armBack)c.armBack();await loadThread(true);}
  function keepDraft(){if(!selected)return;var v=$('#wa-compose-text').value;if(v.trim())waDraft[selected]=v;else delete waDraft[selected];}
  async function action(e){
    var rt=e.target.closest('[data-wa-retry],[data-wa-drop]');
    if(rt){var tid=rt.getAttribute('data-wa-retry')||rt.getAttribute('data-wa-drop'),mi=(waOut[selected]||[]).filter(function(x){return x.id===tid;})[0];
      if(mi&&rt.hasAttribute('data-wa-retry')){mi.state='sending';paintLog(false);waEnqueue(mi);}else if(mi){waOut[selected]=waOut[selected].filter(function(x){return x!==mi;});paintLog(false);}
      return;}
    var threadEl=e.target.closest('[data-wa-thread]');if(threadEl){select(threadEl.dataset.waThread).catch(showError);return;}
    var orderEl=e.target.closest('[data-wa-order]');if(orderEl){var id=orderEl.dataset.waOrder;c.switchTab('orders');c.openDetail(id);return;}
    var b=e.target.closest('[data-wa-action]');if(!b||busy)return;
    var a=b.dataset.waAction;
    if(a==='photo'){
      var photoWs=ws,photoThread=selected,photo=await c.db().storage.from('wa-attachments').createSignedUrl(b.dataset.waMedia,60);
      if(photoWs!==ws||photoThread!==selected||!live())return;
      if(photo.error){c.toast(l('photoError'),'error');return;}c.openLightbox([photo.data.signedUrl],0);return;
    }
    if(!writable()||(['client','exclude'].indexOf(a)>=0&&!owner))return;
    busy=true;b.disabled=true;
    try{
      if(a==='client'||a==='exclude'){
        var contact=threads.find(function(t){return t.id===selected;});if(!contact)return;
        var rule=a==='client'?{client_numbers_add:[contact.phone],excluded_numbers_remove:[contact.phone]}:{excluded_numbers_add:[contact.phone],client_numbers_remove:[contact.phone]};
        await rpc('wa_settings_save',{p_workspace:ws,p_settings:rule});
        if(a==='client')await rpc('wa_thread_action',{p_thread:selected,p_action:'bot'});
        c.toast(l('contactSaved'),'ok');
      }
      else if(['take','bot','close'].indexOf(a)>=0)await rpc('wa_thread_action',{p_thread:selected,p_action:a});
      else if(a==='retry')await rpc('wa_retry',{p_message:b.dataset.waId});
      else if(a==='quote'){
        if(!window.confirm(l('quoteConfirm')))return;
        await rpc('wa_publish_quote',{p_thread:selected,p_order:b.dataset.waId});c.toast(l('quoteSent'),'ok');
      }
      await load();
    }catch(err){c.toast(l('writeError'),'error');}finally{busy=false;b.disabled=false;}
  }
  async function open(){
    if(U.msghub)U.msghub.paint();
    generation++;var previous=ws;ws=state.ws&&state.ws.id;
    if(previous!==ws){$('#wa-phone-code').textContent='';$('#wa-phone-number').value='';$('#wa-phone-form').hidden=true;$('#wa-code-wrap').hidden=true;pairing={};selected=null;threads=[];orders=[];signature='';$('#wa-list').innerHTML='';$('#wa-log').innerHTML='';$('#wa-orders').innerHTML='';$('#wa-compose-text').value='';}
    document.querySelectorAll('#tab-inbox [data-wa-label]').forEach(function(el){el.textContent=l(el.dataset.waLabel);});document.querySelectorAll('#tab-inbox [data-wa-label-title]').forEach(function(el){var v=l(el.dataset.waLabelTitle);el.title=v;el.setAttribute('aria-label',v);});
    $('#wa-search').placeholder=l('search');$('#wa-setting-quick').placeholder=l('qrDefaults').join('\n');$('#wa-compose-text').placeholder=l('placeholder');
    $('#wa-no-workspace').hidden=!!ws;$('#wa-layout').hidden=!ws;$('#wa-settings').hidden=true;$('#wa-gear').hidden=true;$('#wa-off').hidden=true;$('#wa-pairing').hidden=true;$('#wa-qr').src='';$('#wa-conversation').hidden=!selected;$('#wa-info').hidden=!selected;$('#wa-layout').classList.toggle('has-chat',!!selected);$('#wa-select-empty').hidden=!!selected;
    $('#wa-read-only').hidden=!state.readOnly;
    if(!ws||!c.db())return;
    var g=generation,own=await c.db().rpc('is_owner',{p_ws:ws});if(g!==generation||!live())return;owner=!!own.data;
    await load();if(g!==generation||!live())return;renderSettings();loadQuick().then(function(){if(live())$('#wa-setting-quick').value=(quick||[]).join('\n');}).catch(function(){});
    clearInterval(pairTimer);pairTimer=setInterval(function(){fastPairing().catch(function(){});},1000);
    clearInterval(timer);timer=setInterval(function(){if(live())renderPairing();if(live()&&document.visibilityState==='visible')load().catch(showError);},5000);
  }
  function clearSensitive(){
    generation++;clearInterval(timer);clearInterval(pairTimer);timer=null;pairTimer=null;ws=null;selected=null;owner=false;pairing={};threads=[];orders=[];quotes=[];signature='';document.body.classList.remove('wa-in');waOut={};waAlias={};waCache={};waDraft={};waPrev={};
    $('#wa-qr').removeAttribute('src');$('#wa-phone-code').textContent='';$('#wa-phone-number').value='';$('#wa-phone-form').hidden=true;$('#wa-code-wrap').hidden=true;$('#wa-pairing').hidden=true;
    ['wa-list','wa-log','wa-orders'].forEach(function(id){$('#'+id).innerHTML='';});
    $('#wa-compose-text').value='';$('#wa-conversation').hidden=true;$('#wa-info').hidden=true;$('#wa-layout').classList.remove('has-chat');
  }
  async function welcome(){
    var box=$('#wa-welcome');if(!box)return;box.classList.add('hidden');
    if(!state.ws||!state.me||state.readOnly||!c.db())return;
    var id=state.ws.id,results=await Promise.all([c.db().rpc('is_owner',{p_ws:id}),c.db().from('wa_settings').select('connection_ok,last_heartbeat').eq('workspace_id',id).maybeSingle()]);
    if(!state.ws||state.ws.id!==id||state.tab!=='home'||results[0].error||results[1].error)return;
    var st=results[1].data||{},connected=st.connection_ok&&st.last_heartbeat&&Date.now()-new Date(st.last_heartbeat).getTime()<120000;
    box.classList.toggle('hidden',!results[0].data||connected);
  }
  function bind(){
    $('#wa-copy-code').addEventListener('click',copyPairCode);
    $('#wa-phone-toggle').addEventListener('click',function(){$('#wa-phone-form').hidden=!$('#wa-phone-form').hidden;if(!$('#wa-phone-form').hidden)$('#wa-phone-number').focus();});
    $('#wa-phone-form').addEventListener('submit',requestPhone);
    $('#wa-connect').addEventListener('click',function(){requestPair('connect');});
    $('#wa-pair-refresh').addEventListener('click',function(){requestPair('refresh');});
    $('#wa-disconnect').addEventListener('click',function(){requestPair('disconnect');});
    $('#tab-inbox').addEventListener('click',function(e){action(e).catch(showError);});
    $('#wa-back').addEventListener('click',back);$('#wa-act-info').addEventListener('click',function(){showInfo(true);});$('#wa-info-close').addEventListener('click',function(){showInfo(false);});window.addEventListener('resize',waFull);
    $('#wa-qr-btn').addEventListener('click',function(e){e.stopPropagation();toggleQuick();});
    $('#wa-qr-list').addEventListener('click',function(e){var b=e.target.closest('[data-wa-qr]');if(!b)return;var ta=$('#wa-compose-text'),txt=fillQuick(quickList()[+b.dataset.waQr]||'');ta.value=ta.value.trim()?ta.value.replace(/\s+$/,'')+'\n'+txt:txt;ta.dispatchEvent(new Event('input'));toggleQuick(false);ta.focus();});
    $('#wa-qr-edit').addEventListener('click',function(){toggleQuick(false);var d=$('#wa-settings');d.open=true;$('#wa-gear').setAttribute('aria-expanded','true');renderSettings();setTimeout(function(){$('#wa-setting-quick').focus();$('#wa-setting-quick').scrollIntoView({behavior:'smooth',block:'center'});},50);});
    document.addEventListener('click',function(e){if(!$('#wa-qr-pop').hidden&&!e.target.closest('.wa-qr'))toggleQuick(false);});
    $('#wa-info-copy').addEventListener('click',async function(){var ph=$('#wa-info-phone').textContent;try{await navigator.clipboard.writeText(ph);c.toast(l('phoneCopied'),'ok');}catch(e){c.toast(ph,'ok');}});
    (function(){var ta=$('#wa-compose-text');
      function grow(){ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,160)+'px';}
      ta.addEventListener('input',grow);
      ta.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();if(ta.value.trim())$('#wa-composer').requestSubmit();}});
      $('#wa-composer').addEventListener('submit',function(){setTimeout(grow,0);});
    })();
    $('#wa-chips').addEventListener('click',function(e){var b=e.target.closest('[data-wa-f]');if(!b)return;$('#wa-filter').value=b.dataset.waF;renderList();});
    $('#wa-gear').addEventListener('click',function(){var d=$('#wa-settings');d.open=!d.open;this.setAttribute('aria-expanded',String(d.open));if(d.open)d.scrollIntoView({behavior:'smooth',block:'nearest'});});
    $('#wa-search').addEventListener('input',renderList);$('#wa-filter').addEventListener('change',renderList);
    $('#wa-older').addEventListener('click',function(){messageLimit+=100;loadThread(false).catch(showError);});
    $('#wa-refresh').addEventListener('click',function(){load().catch(showError);});$('#wa-more').addEventListener('click',function(){limit+=100;load().catch(showError);});
    $('#wa-settings').addEventListener('toggle',function(){if(this.open)renderSettings();});
    $('#wa-composer').addEventListener('submit',function(e){e.preventDefault();if(!writable()||!selected)return;var input=$('#wa-compose-text'),text=input.value.trim();if(!text)return;
      input.value='';delete waDraft[selected];waSend(selected,text);input.focus();
    });
    $('#wa-settings-form').addEventListener('submit',async function(e){e.preventDefault();if(!owner||!writable()||busy)return;var data={};['enabled','bot_enabled','notify_new','notify_status','notify_payment'].forEach(function(k){data[k]=$('#wa-setting-'+k).checked;});data.new_contact_policy=$('#wa-setting-new_contact_policy').value;
      for(var k of ['client_numbers','excluded_numbers']){
        var nums=$('#wa-setting-'+k).value.split(/[\n,;]+/).map(function(v){return v.replace(/[\s().+\-]/g,'');}).filter(Boolean);
        if(nums.length>5000||nums.some(function(v){return !/^[1-9][0-9]{8,14}$/.test(v);})){c.toast(l('pairInvalidPhone'),'error');return;}
        data[k+'_add']=nums.filter(function(v){return policyDraft[k].indexOf(v)<0;});data[k+'_remove']=policyDraft[k].filter(function(v){return nums.indexOf(v)<0;});
      }
      ['welcome_message','delivery_message','conditions_message'].forEach(function(k){data[k]=$('#wa-setting-'+k).value.trim();});
      data.language=$('#wa-setting-language').value;data.status_template=$('#wa-setting-template').value;busy=true;$('#wa-settings-save').disabled=true;
      var qLines=$('#wa-setting-quick').value.split('\n').map(function(x){return x.trim();}).filter(Boolean).slice(0,30).map(function(x){return x.slice(0,1000);});
      try{await rpc('wa_settings_save',{p_workspace:ws,p_settings:data});
      try{await rpc('wa_quick_replies_save',{p_workspace:ws,p_items:qLines.length?qLines:null});quick=qLines.length?qLines:null;}catch(qe){if(!/wa_quick_replies_save|PGRST202/.test(String(qe.message||qe.code||'')))throw qe;}await load();c.toast(l('saved'),'ok');}catch(err){c.toast(l('writeError'),'error');}finally{busy=false;$('#wa-settings-save').disabled=false;}
    });
  }
  U.inbox={canBack:function(){return document.body.classList.contains('wa-in');},back:back,fit:waFull,bind:bind,open:open,load:load,welcome:welcome,clear:clearSensitive,unread:function(){return ws&&state.ws&&state.ws.id===ws?unreadTotal():0;}};
})(window.ULA);
