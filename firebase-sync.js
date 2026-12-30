'use strict';

// Публичная конфигурация веб-приложения. Не помещайте сюда пароль, PIN
// или ключ сервисного аккаунта. Доступ ограничивается серверными правилами RTDB.
const firebaseConfig = {
  apiKey: "AIzaSyDshFOBQXc2eMDVXd__Qhp04662tNHtbCY",
  authDomain: "apprentice-planner.firebaseapp.com",
  databaseURL: "https://apprentice-planner-default-rtdb.firebaseio.com",
  projectId: "apprentice-planner",
  storageBucket: "apprentice-planner.firebasestorage.app",
  messagingSenderId: "420434863342",
  appId: "1:420434863342:web:03c1ce2faaa8663f84bfff"
};

// PIN вводится пользователем; он не хранится в исходниках.
// Учётные записи профилей задаются в profiles.js.
function pinCredential(pin) {
  if (!/^\d{4}$/.test(pin)) throw new Error('Нужно ввести 4 цифры');
  return 'LB-PIN-' + pin;
}

const CloudCodec = (() => {
  const collections = ['events', 'tasks', 'subjects', 'exams'];
  const settings = ['demo', 'theme', 'sleep', 'buffer', 'profileName', 'avatar', 'showEge'];
  const clone = x => JSON.parse(JSON.stringify(x));
  const idKey = /^[a-zA-Z0-9_-]{1,100}$/;
  const markKey = /^[a-zA-Z0-9_-]{1,100}@\d{4}-\d{2}-\d{2}$/;
  function pack(s) {
    let out = {};
    for (const key of collections) {
      out[key] = Object.fromEntries(s[key].map(item => {
        if (!idKey.test(item.id)) throw Error('Некорректный ID');
        const value = clone(item);
        // RTDB не сохраняет пустые массивы; unpack восстанавливает days.
        return [item.id, value];
      }));
    }
    out.marks = Object.fromEntries(Object.entries(s.marks).map(([k,v])=>{
      if (!markKey.test(k)) throw Error('Некорректная отметка');
      return [k, clone(v)];
    }));
    out.customCategories = clone(s.customCategories || {});
    for (const key of settings) out[key] = s[key];
    return out;
  }
  function unpack(raw, defaults) {
    const obj = raw || {};
    const s = clone(defaults);
    for (const key of collections) {
      s[key] = Object.entries(obj[key] || {}).map(([id,item]) => {
        if (!idKey.test(id) || !item || typeof item !== 'object' || item.id !== id) throw Error('Некорректная запись');
        const value = {...item};
        if (key === 'events') {
          value.days = Array.isArray(value.days) ? value.days.filter(x=>x!==null) : Object.values(value.days || {});
        }
        return value;
      });
    }
    s.marks = obj.marks || {};
    s.customCategories = obj.customCategories || {};
    if (Object.keys(s.marks).some(k=>!markKey.test(k))) throw Error('Некорректная отметка');
    for (const key of settings) if (Object.hasOwn(obj,key)) s[key] = obj[key];
    return s;
  }
  function stable(v) {
    if (Array.isArray(v)) return '['+v.map(stable).join(',')+']';
    if (v && typeof v === 'object') return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
    return JSON.stringify(v);
  }
  function patch(before, after) {
    const a = pack(before), b = pack(after), updates = {};
    // Отдельные сущности и поля настроек, а не перезапись состояния целиком.
    for (const key of [...collections,'marks','customCategories']) {
      for (const id of new Set([...Object.keys(a[key]), ...Object.keys(b[key])])) {
        if (stable(a[key][id]) !== stable(b[key][id])) updates[key+'/'+id] = b[key][id] ?? null;
      }
    }
    for (const key of settings) if (a[key] !== b[key]) updates[key] = b[key];
    return updates;
  }
  return {pack,unpack,patch,clone};
})();

const CloudSync = (() => {
  let auth,db,ref,listener,connRef,connListener,uid,baseline,opts,selectedProfile=LOGIN_PROFILES[0]?.id,currentProfile=null,connected=false,ready=false,pending=0,epoch=0,failed=false,writeFailed=false;
  const el=id=>document.getElementById(id);
  const report=msg=>{el('loginMessage').textContent=msg;};
  const htmlEsc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function renderProfiles(){
    el('profilePicker').innerHTML=LOGIN_PROFILES.map(p=>'<label class="profile-choice"><input type="radio" name="profile" value="'+htmlEsc(p.id)+'" '+(p.id===selectedProfile?'checked':'')+' aria-label="'+htmlEsc(p.label)+'"><span class="profile-option"><span class="profile-emoji">'+htmlEsc(p.avatar)+'</span>'+htmlEsc(p.label)+'</span></label>').join('');
  }
  function profile(){return currentProfile?{id:currentProfile.id,label:currentProfile.label,avatar:currentProfile.avatar}:null;}
  function status() {
    const node=el('syncStatus');
    if (!node) return;
    node.textContent = failed?'Ошибка доступа к базе':writeFailed?'Не удалось сохранить изменение':!ready?'Загрузка…':!connected?(pending?'Нет связи · есть несохранённые изменения':'Нет связи · только просмотр'):pending?'Синхронизация…':'В облаке · синхронизировано';
    node.dataset.state = failed||writeFailed||!connected?'error':pending||!ready?'pending':'ok';
    el('signOut').disabled = pending>0;
  }
  function detach() {
    if(ref&&listener)ref.off('value',listener);
    if(connRef&&connListener)connRef.off('value',connListener);
    ref=null;listener=null;connRef=null;connListener=null;ready=false;connected=false;pending=0;failed=false;writeFailed=false;baseline=null;epoch++;
  }
  function lock(message='') {
    el('appShell').hidden=true;
    el('loginGate').hidden=false;
    el('loginForm').hidden=false;
    el('loginButton').disabled=false;
    el('gateSignOut').hidden=true;
    el('loginPassword').value='';
    renderProfiles();
    report(message);
    opts.onLock();
  }
  function messageFor(error) {
    const code=error?.code||'';
    if(code==='auth/too-many-requests')return 'Слишком много попыток. Попробуйте позже.';
    if(code==='auth/network-request-failed')return 'Нет соединения с Firebase. Проверьте интернет.';
    if(code==='auth/operation-not-allowed')return 'Включите Email/Password в Firebase Authentication.';
    if(code==='auth/user-disabled')return 'Аккаунт отключён.';
    if(code==='auth/invalid-api-key'||code==='auth/app-not-authorized')return 'Проверьте конфигурацию проекта и ограничения API-ключа.';
    return 'Не удалось войти. Проверьте PIN-код и настройку аккаунта в Firebase.';
  }
  async function start(options) {
    opts=options;
    renderProfiles();
    el('profilePicker').addEventListener('change',ev=>{if(ev.target.name==='profile'&&LOGIN_PROFILES.some(p=>p.id===ev.target.value)){selectedProfile=ev.target.value;el('loginPassword').value='';report('');}});
    el('appShell').hidden=true;
    el('loginForm').hidden=true;
    report('Подключение к Firebase…');
    if(!LOGIN_PROFILES.length||new Set(LOGIN_PROFILES.map(p=>p.id)).size!==LOGIN_PROFILES.length||new Set(LOGIN_PROFILES.map(p=>String(p.email).toLowerCase())).size!==LOGIN_PROFILES.length||LOGIN_PROFILES.some(p=>!p.id||!p.label||!p.email)){
      report('Проверьте profiles.js: профили должны иметь уникальные ID и email.');return;
    }
    if(typeof firebase==='undefined'){
      report('Не загрузился Firebase SDK. Проверьте интернет и доступ к gstatic.com, затем обновите страницу.');
      return;
    }
    try {
      firebase.initializeApp(firebaseConfig);
      auth=firebase.auth();db=firebase.database();
      await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
    } catch(error) {report('Не удалось подключиться к Firebase. Проверьте конфигурацию и настройки браузера.');return;}
    el('loginForm').addEventListener('submit',async ev=>{
      ev.preventDefault();el('loginButton').disabled=true;report('Проверка данных…');
      const pin=el('loginPassword').value;
      if(!/^\d{4}$/.test(pin)){report('Введите ровно четыре цифры.');el('loginButton').disabled=false;return;}
      const chosen=LOGIN_PROFILES.find(p=>p.id===selectedProfile);
      if(!chosen){report('Выберите профиль.');el('loginButton').disabled=false;return;}
      try {await auth.signInWithEmailAndPassword(chosen.email,pinCredential(pin));}
      catch(error) {report(messageFor(error));el('loginButton').disabled=false;}
      finally {el('loginPassword').value='';}
    });
    el('signOut').onclick=el('gateSignOut').onclick=async()=>{
      if(pending){alert('Дождитесь окончания синхронизации, прежде чем выйти.');return;}
      try{await auth.signOut();}catch{alert('Не удалось выйти. Повторите попытку.');}
    };
    window.addEventListener('beforeunload',ev=>{if(pending){ev.preventDefault();ev.returnValue='';}});
    auth.onAuthStateChanged(user=>{
      detach();uid=user?.uid||null;currentProfile=null;
      if(!uid){lock();return;}
      currentProfile=LOGIN_PROFILES.find(p=>p.email.toLowerCase()===String(user.email||'').toLowerCase())||null;
      if(!currentProfile){uid=null;lock('Эта учётная запись не привязана к профилю. Проверьте profiles.js.');auth.signOut().catch(()=>{});return;}
      selectedProfile=currentProfile.id;
      opts.onLock();el('appShell').hidden=true;el('loginGate').hidden=false;el('loginForm').hidden=true;el('gateSignOut').hidden=false;
      report('Вход выполнен. Загружаем ваш план…');
      const token=epoch;
      ref=db.ref('lifebalance/'+uid);
      connRef=db.ref('.info/connected');
      connListener=snapshot=>{if(token!==epoch)return;connected=snapshot.val()===true;status();};
      connRef.on('value',connListener);
      listener=snapshot=>{
        if(token!==epoch)return;
        try {
          const next=CloudCodec.unpack(snapshot.val(),opts.blank());
          if(!opts.validate(next)) throw Error('Некорректный формат');
          baseline=CloudCodec.clone(next);
          ready=true;failed=false;
          opts.onState(next);
          el('loginGate').hidden=true;el('appShell').hidden=false;
          status();
        } catch(error) {ready=false;failed=true;el('appShell').hidden=true;el('loginGate').hidden=false;opts.onLock();report('Формат данных в базе не распознан. Запись заблокирована, чтобы не потерять данные.');status();}
      };
      ref.on('value',listener,error=>{
        if(token!==epoch)return;ready=false;failed=true;el('appShell').hidden=true;el('loginGate').hidden=false;opts.onLock();report('Нет доступа к базе. Проверьте правила Realtime Database и UID пользователя.');status();
      });
    },()=>lock('Не удалось проверить сессию Firebase. Обновите страницу.'));
  }
  function canWrite(){return !!ref&&ready&&connected&&!failed;}
  function revision(){return uid?epoch:null;}
  function save(next){
    if(!canWrite()||!baseline){opts.onError('Нет соединения с базой. Изменение не сохранено.');return false;}
    let updates;
    try {if(!opts.validate(next))throw Error('Invalid state');updates=CloudCodec.patch(baseline,next);}catch{opts.onError('Неверный формат записи. Изменение не сохранено.');return false;}
    if(!Object.keys(updates).length)return true;
    const token=epoch, target=ref, previous=CloudCodec.clone(baseline);
    baseline=CloudCodec.clone(next);
    pending++;writeFailed=false;status();
    let task;
    try {task=target.update(updates);} catch(error){baseline=previous;pending--;writeFailed=true;status();opts.onError('Не удалось отправить изменение в Firebase.');return false;}
    task.then(()=>{
      if(token!==epoch)return;pending--;status();
    }).catch(error=>{
      if(token!==epoch)return;pending--;writeFailed=true;status();
      opts.onError('Firebase отклонил запись. Проверьте права и попробуйте ещё раз.');
      // SDK отменяет локальное оптимистичное обновление при отказе сервера.
      // Дополнительно перечитываем состояние, не переписывая базу.
      target.once('value').then(listener).catch(()=>{});
    });
    return true;
  }
  function snapshot(){return baseline?CloudCodec.clone(baseline):null;}
  return {start,save,canWrite,snapshot,revision,profile};
})();
