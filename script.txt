(() => {
  'use strict';

  const views = Array.from(document.querySelectorAll('.view'));
  const tabs = document.querySelector('.tabs');
  // Keep the primary dock outside the scrolling <main> tree so mobile scroll
  // containers/containing blocks cannot move it with feed content.
  if (tabs && tabs.parentElement !== document.body) document.body.appendChild(tabs);

  // Bottom navigation uses a fixed layout-viewport anchor. Do not recalculate
  // its bottom offset on VisualViewport scroll/touch events; Android Chrome can
  // report transient offsetTop changes that make a dock visibly jump.

  let currentView = 'feed';
  // Initialize the Supabase client binding before the first renderView() call.
  let yunexSupabase = null;
  let currentProfileAuthUser = null;
  let currentAccountIsPrivate = false;
  let activeSearchedProfile = null;
  let activeChatProfileId = null;
  let activeChatConversationId = null;
  let activeChatRealtimeChannel = null;
  let activeChatPresenceChannel = null;
  let activePresenceUserId = null;
  let activePresenceTargetUserId = null;
  let activeDemoUser = { name: 'Riya Creates', handle: '@riya_demo' };
  let activeChatMessagesForMilestones = [];
  let chatMilestoneTimer = null;
  const chatSessionGapMs = 15 * 60 * 1000;
  const chatNicknameStorageKey = 'abaroxPrivateChatNicknamesV1';
  const chatLockStorageKey='abaroxChatLocksPreview';const chatHistoryStorageKey='abaroxRecentChatsPreview';
  const sampleChatUsers=[{name:'Riya Creates',handle:'@riya_demo',avatar:'RC',last:'Welcome to ABAROX 👋'},{name:'Arjun Singh',handle:'@arjun_demo',avatar:'AS',last:'Keep creating. 🚀'}];
  function readChatLocks(){try{return JSON.parse(localStorage.getItem(chatLockStorageKey)||'{}')}catch(_){return {}}}
  function readRecentChats(){try{return JSON.parse(localStorage.getItem(chatHistoryStorageKey)||'[]')}catch(_){return []}}
  function saveRecentChat(user){const list=readRecentChats().filter(x=>x.handle!==user.handle);list.unshift({name:user.name,handle:user.handle,last:'Chat opened'});try{localStorage.setItem(chatHistoryStorageKey,JSON.stringify(list.slice(0,30)))}catch(_){}}
  function chatUserKey(user){return user.handle||user.name}
  function readChatNicknames(){try{return JSON.parse(localStorage.getItem(chatNicknameStorageKey)||'{}')}catch(_){return {}}}
  function chatNicknameKey(){return currentProfileAuthUser?.id&&activeChatProfileId?`${currentProfileAuthUser.id}:${activeChatProfileId}`:''}
  function getLocalChatNickname(){const key=chatNicknameKey();return key?String(readChatNicknames()[key]||'').trim():''}
  function saveLocalChatNickname(value){const key=chatNicknameKey();if(!key)return;const all=readChatNicknames();if(value)all[key]=value;else delete all[key];try{localStorage.setItem(chatNicknameStorageKey,JSON.stringify(all))}catch(_){}}
  function updateChatHeaderIdentity(){
    const title=document.getElementById('chatName');
    const original=document.getElementById('chatOriginalName');
    const nickname=getLocalChatNickname();
    const realName=activeDemoUser.name||'ABAROX User';
    if(title)title.textContent=nickname||realName;
    if(original){original.textContent=realName;original.hidden=!nickname;}
    const typingName=document.getElementById('typingName');if(typingName)typingName.textContent=realName.split(/\s+/)[0];
  }
  function openChatNicknameEditor(){
    if(!activeChatProfileId||!currentProfileAuthUser?.id){alert('Nickname set karne ke liye pehle kisi real ABAROX chat ko kholen.');return;}
    const overlay=document.getElementById('chatNicknameOverlay');const input=document.getElementById('chatNicknameInput');const remove=document.getElementById('removeChatNickname');
    if(!overlay||!input)return;
    input.value=getLocalChatNickname();if(remove)remove.hidden=!input.value;overlay.hidden=false;window.setTimeout(()=>input.focus(),80);
  }
  function startChatMilestoneClock(){if(chatMilestoneTimer)clearInterval(chatMilestoneTimer);chatMilestoneTimer=window.setInterval(refreshChatMilestones,15000);refreshChatMilestones();}
  function stopChatMilestoneClock(){if(chatMilestoneTimer){clearInterval(chatMilestoneTimer);chatMilestoneTimer=null;}}
  function rememberMilestoneMessage(message){if(!message?.id)return;const index=activeChatMessagesForMilestones.findIndex(item=>item.id===message.id);if(index>=0)activeChatMessagesForMilestones[index]=message;else activeChatMessagesForMilestones.push(message);activeChatMessagesForMilestones.sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));}
  function refreshChatMilestones(){
    const box=document.getElementById('chatMessages');if(!box)return;
    box.querySelectorAll('.chat-time-milestone').forEach(node=>node.remove());
    const messages=activeChatMessagesForMilestones.filter(m=>m?.created_at).slice().sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
    if(!messages.length)return;
    const sessions=[];
    messages.forEach(message=>{
      const stamp=new Date(message.created_at).getTime();if(!Number.isFinite(stamp))return;
      let session=sessions[sessions.length-1];
      if(!session||stamp-session.lastAt>chatSessionGapMs){session={messages:[],startAt:stamp,lastAt:stamp};sessions.push(session);}
      session.messages.push(message);session.lastAt=stamp;
    });
    const now=Date.now();
    sessions.forEach(session=>{
      const sessionEnd=now-session.lastAt<=chatSessionGapMs?now:session.lastAt;
      const completedHours=Math.min(24,Math.floor((sessionEnd-session.startAt)/3600000));
      for(let hour=1;hour<=completedHours;hour++){
        const markerAt=session.startAt+hour*3600000;
        const marker=document.createElement('div');marker.className='chat-time-milestone';
        marker.textContent=`◷ ${hour} ${hour===1?'घंटा':'घंटे'} लगातार चैट हुई`;
        const nextMessage=session.messages.find(m=>new Date(m.created_at).getTime()>=markerAt);
        const nextBubble=nextMessage?Array.from(box.querySelectorAll('[data-message-id]')).find(el=>el.dataset.messageId===String(nextMessage.id)):null;
        if(nextBubble)box.insertBefore(marker,nextBubble);else box.appendChild(marker);
      }
    });
  }
  function setActiveChat(user){activeDemoUser={name:user.name||'ABAROX User',handle:user.handle||'@creator_demo'};updateChatHeaderIdentity();const avatar=document.getElementById('chatAvatar');if(avatar){avatar.dataset.profileAvatar='user:'+activeDemoUser.handle;avatar.textContent=activeDemoUser.name[0].toUpperCase();}refreshAllProfileAvatars();saveRecentChat(activeDemoUser);updateChatLockMenu();}
  function updateChatLockMenu(){const button=document.getElementById('chatLockOption');if(button){const locked=!!readChatLocks()[chatUserKey(activeDemoUser)];button.textContent=locked?'🔓 Remove Chat Lock':'🔒 Chat Lock';}}
  async function renderChatList(query='',unlockedKey=null){
    const box=document.getElementById('chatListResults');if(!box)return;box.replaceChildren();
    if(!yunexSupabase){showChatListMessage('Messaging service is unavailable.');return;}
    const {data:sessionData,error:sessionError}=await yunexSupabase.auth.getSession();
    const viewer=sessionData?.session?.user;
    if(sessionError||!viewer){showChatListMessage('Login karke apni chats dekhein.');return;}
    const {data:conversations,error}=await yunexSupabase.from('chat_conversations').select('id,user_one,user_two,last_message_at').or(`user_one.eq.${viewer.id},user_two.eq.${viewer.id}`).order('last_message_at',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false});
    if(error){console.warn('Could not load conversations:',error.message);showChatListMessage('Chats load nahi hui: '+error.message);return;}
    const ids=[...new Set((conversations||[]).map(c=>c.user_one===viewer.id?c.user_two:c.user_one))];
    let profiles=[];
    if(ids.length){const result=await yunexSupabase.from('profiles').select('id,full_name,username,avatar_path').in('id',ids);if(result.error){console.warn('Could not load chat profiles:',result.error.message);}else profiles=result.data||[];}
    const conversationIds=(conversations||[]).map(c=>c.id);let latestByConversation=new Map();
    if(conversationIds.length){const recent=await yunexSupabase.from('chat_messages').select('conversation_id,body,created_at').in('conversation_id',conversationIds).order('created_at',{ascending:false}).limit(Math.min(300,conversationIds.length*5));if(!recent.error)(recent.data||[]).forEach(m=>{if(!latestByConversation.has(m.conversation_id))latestByConversation.set(m.conversation_id,m);});}
    const q=(query||'').trim().toLowerCase();const locks=readChatLocks();let count=0;
    (conversations||[]).forEach(conversation=>{
      const otherId=conversation.user_one===viewer.id?conversation.user_two:conversation.user_one;
      const profile=profiles.find(p=>p.id===otherId);if(!profile)return;
      const name=profile.full_name||profile.username||'ABAROX User';const handle='@'+(profile.username||'user');
      const lockKey=handle||name;const isLocked=!!locks[lockKey];if(isLocked&&unlockedKey!==lockKey)return;
      if(q&&!isLocked&&!name.toLowerCase().includes(q)&&!handle.toLowerCase().includes(q))return;
      if(isLocked&&unlockedKey!==lockKey)return;
      const latest=latestByConversation.get(conversation.id);const preview=latest?(latest.body||'Message').slice(0,54):'No messages yet';
      const row=makeChatListRow({name,handle,profileId:otherId,last:preview},!!isLocked);row.dataset.conversationId=conversation.id;box.appendChild(row);count++;
    });
    if(!count)showChatListMessage(q?'No matching chats found.':'No chats yet. Explore a profile and tap Message to start.');
  }
  function showChatListMessage(message){const box=document.getElementById('chatListResults');if(!box)return;const empty=document.createElement('p');empty.className='chat-list-empty';empty.textContent=message;box.appendChild(empty);}
  function makeChatListRow(user,unlocked){const row=document.createElement('button');row.type='button';row.className='chat-list-row'+(unlocked?' unlocked':'');row.dataset.chatHandle=user.handle||'';row.dataset.chatName=user.name||'ABAROX User';row.dataset.profileId=user.profileId||'';row.innerHTML='<span class="chat-list-avatar"></span><span class="chat-list-copy"><b></b><small></small></span><span class="chat-list-row-state"></span>';row.querySelector('.chat-list-avatar').textContent=user.avatar||String(user.name||'A').split(/\s+/).map(x=>x[0]).join('').slice(0,2);row.querySelector('b').textContent=user.name||'ABAROX User';row.querySelector('small').textContent=user.last||'Open conversation';row.querySelector('.chat-list-row-state').textContent='›';return row;}
  async function openSupabaseChat(user){
    if(!yunexSupabase||!user?.profileId){alert('Is profile ke liye real ABAROX account ID available nahi hai. Explore se Supabase profile kholen.');return false;}
    const {data:sessionData,error:sessionError}=await yunexSupabase.auth.getSession();
    const viewer=sessionData?.session?.user;
    if(sessionError||!viewer){alert('Chat ke liye pehle login karein.');return false;}
    currentProfileAuthUser=viewer;
    if(viewer.id===user.profileId){alert('Aap apne aap ko message nahi bhej sakte.');return false;}

    const [userOne,userTwo]=[viewer.id,user.profileId].sort();
    // Ask the database's pair-level permission function before opening or creating a chat.
    const permission=await yunexSupabase.rpc('can_chat_between',{p_user_one:userOne,p_user_two:userTwo});
    if(permission.error){console.warn('Chat permission check failed:',permission.error.message);alert('Chat permission verify nahi ho saki: '+permission.error.message);return false;}
    if(permission.data!==true){alert('Is account ke saath message karne ke liye follow permission poori honi zaroori hai. Private account ki request accept honi chahiye.');return false;}

    const {data:profile,error:profileError}=await yunexSupabase.from('profiles')
      .select('id,full_name,username,avatar_path,is_private').eq('id',user.profileId).maybeSingle();
    if(profileError||!profile){alert('Is profile ki details load nahi ho saki: '+(profileError?.message||'Profile unavailable'));return false;}

    let {data:conversation,error}=await yunexSupabase.from('chat_conversations')
      .select('id,user_one,user_two').eq('user_one',userOne).eq('user_two',userTwo).maybeSingle();
    if(error){alert('Chat check nahi ho saki: '+error.message);return false;}
    if(!conversation){
      const created=await yunexSupabase.from('chat_conversations')
        .insert({user_one:userOne,user_two:userTwo}).select('id,user_one,user_two').single();
      conversation=created.data;error=created.error;
      if(error){
        // A simultaneous open from another device may have created the unique pair first.
        const retry=await yunexSupabase.from('chat_conversations')
          .select('id,user_one,user_two').eq('user_one',userOne).eq('user_two',userTwo).maybeSingle();
        conversation=retry.data;
        if(retry.error||!conversation){alert('Chat create nahi hui: '+(error.message||retry.error?.message||'Unknown error'));return false;}
      }
    }

    activeChatProfileId=profile.id;activeChatConversationId=conversation.id;
    activeChatMessagesForMilestones=[];
    activeDemoUser={name:profile.full_name||profile.username||user.name||'ABAROX User',handle:'@'+(profile.username||'user')};
    updateChatHeaderIdentity();
    const avatar=document.getElementById('chatAvatar');
    if(avatar){
      avatar.dataset.profileAvatar='user:'+profile.id;avatar.dataset.remoteAvatar='false';
      avatar.textContent=activeDemoUser.name.slice(0,1).toUpperCase();
      if(profile.avatar_path){
        const publicUrl=/^https?:\/\//i.test(profile.avatar_path)?profile.avatar_path:yunexSupabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data?.publicUrl;
        if(publicUrl){avatar.dataset.remoteAvatar='true';let image=avatar.querySelector('img.profile-avatar-image');if(!image){avatar.textContent='';image=document.createElement('img');image.className='profile-avatar-image';image.alt=activeDemoUser.name+' profile photo';avatar.appendChild(image);}image.src=publicUrl;}
      }
    }
    refreshAllProfileAvatars();updateChatLockMenu();
    await loadSupabaseMessages(conversation.id,viewer.id,false);
    await subscribeToSupabaseMessages(conversation.id,viewer.id);
    // Catch messages sent in the small interval between the first read and subscription.
    await loadSupabaseMessages(conversation.id,viewer.id,true);
    startChatMilestoneClock();
    await startChatPresence(conversation.id, viewer.id, profile.id);
    await markChatMessagesDelivered(conversation.id);
    if (document.visibilityState === 'visible') {
      window.setTimeout(() => markChatMessagesSeen(conversation.id), 900);
    }
    return true;
  }
  function updateMessageReceipt(bubble, message) {
    if (!bubble || !message || !bubble.classList.contains('sent')) return;
    let status = bubble.querySelector('.message-status');
    if (!status) {
      status = document.createElement('span');
      status.className = 'message-status';
      bubble.querySelector('.message-meta')?.appendChild(status);
    }
    status.textContent = message.read_at ? '✓✓' : (message.delivered_at ? '✓✓' : '✓');
    status.classList.toggle('is-seen', !!message.read_at);
    status.setAttribute('aria-label', message.read_at ? 'Seen' : (message.delivered_at ? 'Delivered' : 'Sent'));
    status.title = message.read_at ? 'Seen' : (message.delivered_at ? 'Delivered' : 'Sent');
  }
  function renderSupabaseMessage(message,viewerId){
    const box=document.getElementById('chatMessages');if(!box||!message)return;
    const existing=box.querySelector(`[data-message-id="${message.id}"]`);
    if(existing){updateMessageReceipt(existing,message);return;}
    const empty=box.querySelector('.chat-empty-state');if(empty)empty.remove();
    const bubble=document.createElement('div');const sent=message.sender_id===viewerId;bubble.className='chat-bubble '+(sent?'sent':'received');bubble.dataset.messageId=message.id;
    const body=document.createElement('div');body.textContent=message.deleted_at?'This message was deleted':message.body||'';bubble.appendChild(body);
    const meta=document.createElement('div');meta.className='message-meta'+(sent?' sent-meta':'');const time=document.createElement('time');time.textContent=new Intl.DateTimeFormat([],{hour:'numeric',minute:'2-digit'}).format(new Date(message.created_at));meta.appendChild(time);bubble.appendChild(meta);
    if(sent) updateMessageReceipt(bubble,message);
    box.appendChild(bubble);box.scrollTop=box.scrollHeight;
  }
  async function markChatMessagesDelivered(conversationId){
    if(!yunexSupabase||!conversationId)return;
    const {error}=await yunexSupabase.rpc('mark_chat_messages_delivered',{p_conversation_id:conversationId});
    if(error)console.warn('Could not mark messages delivered:',error.message);
  }
  async function markChatMessagesSeen(conversationId){
    if(!yunexSupabase||!conversationId||document.visibilityState!=='visible')return;
    const {error}=await yunexSupabase.rpc('mark_chat_messages_seen',{p_conversation_id:conversationId});
    if(error)console.warn('Could not mark messages seen:',error.message);
  }
  async function loadSupabaseMessages(conversationId,viewerId,append=false){
    const box=document.getElementById('chatMessages');if(!box)return;
    if(!append)box.replaceChildren();
    const {data,error}=await yunexSupabase.from('chat_messages')
      .select('id,sender_id,body,created_at,deleted_at,delivered_at,read_at').eq('conversation_id',conversationId)
      .order('created_at',{ascending:true}).limit(300);
    if(error){console.warn('Could not load chat messages:',error.message);if(!append)showChatMessageError('Messages load nahi hue: '+error.message);return;}
    if(!append){box.replaceChildren();activeChatMessagesForMilestones=(data||[]).slice();}
    else (data||[]).forEach(rememberMilestoneMessage);
    if(!data?.length&&!box.querySelector('.chat-bubble')){
      const empty=document.createElement('div');empty.className='chat-empty-state';empty.textContent='This chat is empty. Send your first message.';box.appendChild(empty);refreshChatMilestones();return;
    }
    data.forEach(message=>renderSupabaseMessage(message,viewerId));
    refreshChatMilestones();
  }
  function subscribeToSupabaseMessages(conversationId,viewerId){
    if(activeChatRealtimeChannel){yunexSupabase.removeChannel(activeChatRealtimeChannel);activeChatRealtimeChannel=null;}
    return new Promise(resolve=>{
      let settled=false;const finish=value=>{if(!settled){settled=true;clearTimeout(timeout);resolve(value);}};
      const timeout=setTimeout(()=>{console.warn('Chat realtime subscription timed out; messages can still be refreshed.');finish(false);},6000);
      activeChatRealtimeChannel=yunexSupabase.channel('abarox-chat-'+conversationId)
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages',filter:'conversation_id=eq.'+conversationId},payload=>{
          const empty=document.querySelector('#chatMessages .chat-empty-state');if(empty)empty.remove();
          renderSupabaseMessage(payload.new,viewerId);
          rememberMilestoneMessage(payload.new);refreshChatMilestones();
          if(payload.new.sender_id!==viewerId && document.visibilityState==='visible'){
            markChatMessagesDelivered(conversationId);
            window.setTimeout(()=>markChatMessagesSeen(conversationId),700);
          }
        })
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chat_messages',filter:'conversation_id=eq.'+conversationId},payload=>{
          const bubble=document.querySelector('#chatMessages [data-message-id="'+payload.new.id+'"]');
          if(bubble&&payload.new.deleted_at){const body=bubble.firstElementChild;if(body)body.textContent='This message was deleted';}
          if(bubble)updateMessageReceipt(bubble,payload.new);
        })
        .subscribe(status=>{
          if(status==='SUBSCRIBED')finish(true);
          else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){console.warn('Chat realtime subscription status:',status);finish(false);}
        });
    });
  }
  function setChatOnlineState(isOnline){
    const status=document.getElementById('chatPresenceStatus');const text=document.getElementById('chatPresenceText');
    if(!status||!text)return;
    text.textContent=isOnline?'Online':'Offline';
    status.classList.toggle('is-offline',!isOnline);
    status.classList.remove('is-typing');
    status.setAttribute('aria-label',isOnline?'Online':'Offline');
  }
  function refreshGlobalPresence(){
    if(!activeChatPresenceChannel||!activePresenceTargetUserId)return;
    const state=activeChatPresenceChannel.presenceState();
    const online=Object.values(state).flat().some(meta=>meta&&meta.user_id===activePresenceTargetUserId);
    setChatOnlineState(online);
  }
  async function startGlobalPresence(viewerId){
    if(!yunexSupabase||!viewerId)return;
    if(activeChatPresenceChannel&&activePresenceUserId===viewerId)return;
    if(activeChatPresenceChannel){await yunexSupabase.removeChannel(activeChatPresenceChannel);activeChatPresenceChannel=null;}
    activePresenceUserId=viewerId;
    const channel=yunexSupabase.channel('abarox-global-presence',{config:{presence:{key:viewerId}}});
    activeChatPresenceChannel=channel;
    channel.on('presence',{event:'sync'},refreshGlobalPresence)
      .on('presence',{event:'join'},refreshGlobalPresence)
      .on('presence',{event:'leave'},refreshGlobalPresence)
      .subscribe(async status=>{
        if(status==='SUBSCRIBED'){
          try{await channel.track({user_id:viewerId,online_at:new Date().toISOString()});}
          catch(error){console.warn('Presence tracking failed:',error?.message||error);}
          refreshGlobalPresence();
        }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
          if(activePresenceUserId===viewerId)setChatOnlineState(false);
        }
      });
  }
  async function startChatPresence(conversationId,viewerId,otherUserId){
    activePresenceTargetUserId=otherUserId||null;
    await startGlobalPresence(viewerId);
    refreshGlobalPresence();
  }
  function showChatMessageError(message){const box=document.getElementById('chatMessages');if(!box)return;box.replaceChildren();const error=document.createElement('div');error.className='chat-empty-state';error.textContent=message;box.appendChild(error);}
  async function hashChatCode(code){if(window.crypto&&crypto.subtle){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');}return 'demo:'+code;}
  let exitWarningAt = 0;
  let chatKeyboardHistoryEntry = false;

  // One avatar renderer is shared by every place a profile appears.
  function profilePhotoKey(key) { return key === 'founder' ? 'yunexFounderPhoto' : `yunexProfilePhoto:${key.replace(/^user:/, '')}`; }
  function renderProfileAvatar(element, key, fallbackText) {
    if (!element || !key) return;
    // A Supabase-backed avatar is authoritative across browsers. Do not replace
    // or remove it during later localStorage-only avatar refreshes.
    if (element.dataset.remoteAvatar === 'true') return;
    let photo = '';
    try { photo = localStorage.getItem(profilePhotoKey(key)) || (key === 'founder' ? localStorage.getItem('yunexFounderPhoto') : ''); } catch (_) {}
    element.classList.add('has-profile-photo');
    let img = element.querySelector(':scope > img.profile-avatar-image');
    if (photo) {
      if (!img) { element.textContent = ''; img = document.createElement('img'); img.className = 'profile-avatar-image'; img.alt = 'Profile photo'; element.appendChild(img); }
      if (img.src !== photo) img.src = photo;
      element.setAttribute('data-photo-loaded', 'true');
    } else {
      if (img) img.remove();
      if (fallbackText && !element.textContent.trim()) element.textContent = fallbackText;
      element.removeAttribute('data-photo-loaded');
    }
  }
  function refreshAllProfileAvatars() {
    document.querySelectorAll('[data-profile-avatar]').forEach(el => {
      const key = el.dataset.profileAvatar;
      const fallback = el.dataset.user ? el.dataset.user.split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase() : (key === 'founder' ? 'AB' : (el.textContent || '?'));
      renderProfileAvatar(el, key, fallback);
    });
  }
  refreshAllProfileAvatars();

  function renderView(id) {
    if (!document.getElementById(id)) id = 'feed';
    if (id === 'adminPanel' && !window.__abaroxFounderAdminVerified) id = 'profile';
    if (id !== 'chat' && yunexSupabase) {
      if (activeChatRealtimeChannel) yunexSupabase.removeChannel(activeChatRealtimeChannel);
      activeChatRealtimeChannel = null;
      setChatOnlineState(false);
    }
    if(id!=='chat')stopChatMilestoneClock();
    currentView = id;
    if (id !== 'chat') chatKeyboardHistoryEntry = false;
    views.forEach(view => view.classList.toggle('active', view.id === id));
    document.querySelectorAll('.tab[data-view]').forEach(button => {
      button.classList.toggle('active', button.dataset.view === id);
    });
    if (tabs) tabs.hidden = (id === 'account' || id === 'chat');
    document.body.classList.toggle('section-open', id !== 'feed');
    document.body.classList.toggle('registration-open', id === 'account');
    document.body.classList.toggle('chat-open', id === 'chat');
    document.body.classList.toggle('founder-account-open', id === 'profile');
    document.body.classList.toggle('public-profile-open', id === 'demoProfile');
    const profileView = document.getElementById('profile');
    if (profileView && id !== 'profile') profileView.classList.remove('cover-expanded');
    document.querySelectorAll('main > .view.active .back-home, main > .view.active .back-button, main > .view.active .back-btn, main > .view.active [data-action="back"]').forEach(button => button.remove());
    if (id === 'chat') { syncVisibleViewport(); const box = document.getElementById('chatMessages'); if (box) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; }); }
    else window.scrollTo(0, 0);
  }

  // Track the actual visible viewport. Android keyboards may resize the
  // layout viewport or overlay it; bottom-gap handles both modes.
  function syncVisibleViewport() {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    const layoutHeight = document.documentElement.clientHeight || window.innerHeight;
    const bottomGap = Math.max(0, layoutHeight - height - top);
    document.documentElement.style.setProperty('--yunex-vv-height', `${Math.max(1, height)}px`);
    document.documentElement.style.setProperty('--yunex-vv-top', `${Math.max(0, top)}px`);
    document.documentElement.style.setProperty('--yunex-vv-bottom-gap', `${bottomGap}px`);
  }
  syncVisibleViewport();
  window.addEventListener('resize', syncVisibleViewport, { passive: true });
  window.addEventListener('orientationchange', () => window.setTimeout(syncVisibleViewport, 80), { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncVisibleViewport, { passive: true });
    window.visualViewport.addEventListener('scroll', syncVisibleViewport, { passive: true });
  }
  const chatInputForViewport = document.getElementById('chatInput');
  if (chatInputForViewport) {
    chatInputForViewport.addEventListener('focus', () => {
      if (!chatKeyboardHistoryEntry && currentView === 'chat') {
        history.pushState({ yunex: true, view: 'chat', keyboardSentinel: true }, '', '#chat');
        chatKeyboardHistoryEntry = true;
      }
      syncVisibleViewport();
      requestAnimationFrame(() => {
        syncVisibleViewport();
        const box = document.getElementById('chatMessages');
        if (box) box.scrollTop = box.scrollHeight;
      });
    });
    chatInputForViewport.addEventListener('blur', () => {
      requestAnimationFrame(syncVisibleViewport);
      window.setTimeout(syncVisibleViewport, 120);
    });
  }

  function navigate(id) {
    if (!document.getElementById(id) || id === currentView) return;
    history.pushState({ yunex: true, view: id }, '', '#' + id);
    renderView(id);
  }


  // Start with a clean Home Feed history entry.
  history.replaceState({ yunex: true, view: 'feed' }, '', location.pathname + location.search);
  renderView('feed');

  // Founder-only Admin Panel: data is loaded from existing Supabase tables only.
  const adminWorkspace = document.getElementById('adminWorkspace');
  const adminEsc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  async function verifyFounderAdmin() {
    if (!yunexSupabase) return false;
    const { data: sessionData } = await yunexSupabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user || user.id !== FOUNDER_AUTH_ID) return false;
    const { data, error } = await yunexSupabase.rpc('is_abarox_founder');
    return !error && data === true;
  }
  function adminSet(html) { if (adminWorkspace) adminWorkspace.innerHTML = html; }
  const adminSectionTitles = {dashboard:'Dashboard',users:'User Management',community:'Follow & Friends Management',content:'Content Management',safety:'Chat & Safety Center',verification:'Celebrity Verification',competitions:'Competition Management',notifications:'Admin Notifications',security:'Admin & Security',settings:'Platform Settings'};
  function adminShowLanding() {
    const panel = document.getElementById('adminPanel');
    panel?.classList.remove('admin-subpage-open');
    const title = document.getElementById('adminPageTitle');
    const subtitle = document.getElementById('adminPageSubtitle');
    if (title) title.textContent = 'ABAROX Admin Panel';
    if (subtitle) subtitle.textContent = 'Choose a module to manage the platform';
    if (adminWorkspace) adminSet('<div class="admin-workspace-empty"><span>♛</span><h2>Welcome to ABAROX Admin</h2><p>Choose any module above. Each module opens as a separate screen. Use your device or browser Back button to return to the previous screen.</p></div>');
    document.querySelectorAll('[data-admin-section]').forEach(b=>b.classList.remove('selected'));
  }
  function openAdminSection(section, push=true) {
    if (!adminSectionTitles[section]) return;
    if (push) history.pushState({yunex:true,view:'adminPanel',adminSection:section}, '', '#adminPanel/' + section);
    adminLoad(section);
  }
  function adminStat(label, value) { return `<div class="admin-stat"><b>${adminEsc(value)}</b><small>${adminEsc(label)}</small></div>`; }
  async function adminLoad(section='dashboard') {
    if (!await verifyFounderAdmin()) { window.__abaroxFounderAdminVerified=false; alert('Founder permission verify nahi hui.'); renderView('profile'); return; }
    window.__abaroxFounderAdminVerified=true;
    document.getElementById('adminPanel')?.classList.add('admin-subpage-open');
    const pageTitle = document.getElementById('adminPageTitle');
    const pageSubtitle = document.getElementById('adminPageSubtitle');
    if (pageTitle) pageTitle.textContent = adminSectionTitles[section] || 'ABAROX Admin';
    if (pageSubtitle) pageSubtitle.textContent = 'Founder Control Center';
    document.querySelectorAll('[data-admin-section]').forEach(b=>b.classList.toggle('selected',b.dataset.adminSection===section));
    if (!adminWorkspace) return;
    adminSet('<p class="muted">Loading secure admin data…</p>');
    const db=yunexSupabase;
    if(section==='dashboard'){
      const {data:stats,error}=await db.rpc('get_abarox_admin_dashboard_stats');
      if(error){
        const badge=document.getElementById('adminUnreadBadge');
        if(badge) badge.hidden=true;
        const summary=document.getElementById('adminUnreadSummary');
        if(summary) summary.textContent='Dashboard data unavailable';
        adminSet(`<h2>Platform Dashboard</h2><div class="admin-warning">Secure dashboard data load nahi ho saka: ${adminEsc(error.message)}. Founder access aur database function ki permission check karein.</div><button type="button" data-admin-retry-dashboard>Retry</button>`);
        return;
      }
      const value=(key)=>Number(stats?.[key] ?? 0).toLocaleString('en-IN');
      const unread=Number(stats?.unread_admin_notifications ?? 0);
      const badge=document.getElementById('adminUnreadBadge');
      if(badge){badge.hidden=!unread;badge.textContent=unread.toLocaleString('en-IN');}
      const summary=document.getElementById('adminUnreadSummary');
      if(summary)summary.textContent=`${unread.toLocaleString('en-IN')} unread · separate from user notifications`;
      adminSet(`<h2>Platform Dashboard</h2><p class="muted">Live, Founder-only statistics from the secure database function.</p><div class="admin-stat-grid">
        ${adminStat('Total users',value('total_users'))}
        ${adminStat('New users today',value('new_users_today'))}
        ${adminStat('New users · last 7 days',value('new_users_last_7_days'))}
        ${adminStat('Accepted follows',value('total_follows'))}
        ${adminStat('Pending follow requests',value('pending_follow_requests'))}
        ${adminStat('Pending safety reports',value('pending_safety_reports'))}
        ${adminStat('Pending celebrity requests',value('pending_celebrity_requests'))}
        ${adminStat('Unread admin notifications',value('unread_admin_notifications'))}
        ${adminStat('Chat conversations',value('total_conversations'))}
        ${adminStat('Chat messages',value('total_messages'))}
      </div><div class="admin-warning">Posts/Reels, Active Users aur Competitions ke आँकड़े अभी नहीं दिखाए जा रहे, क्योंकि इनके लिए जरूरी backend data उपलब्ध/पुष्ट नहीं है।</div>`);
      return;
    }
    if(section==='users'){
      adminSet(`<h2>User Management</h2><p class="muted">Search live profiles. Suspension/ban controls are withheld until a secure account-status backend exists.</p><div class="admin-section-toolbar"><input id="adminUserSearch" placeholder="Search name, username or ABAROX ID"></div><div id="adminUserResults" class="admin-record-list"><div class="admin-empty">Search to load accounts.</div></div>`);return;
    }
    if(section==='community'){
      const [f,r]=await Promise.all([db.from('follows').select('follower_id,following_id,created_at').order('created_at',{ascending:false}).limit(30),db.from('follow_requests').select('id,requester_id,target_user_id,status,created_at').order('created_at',{ascending:false}).limit(30)]);
      adminSet(`<h2>Follow & Friends Management</h2><p class="muted">Latest relationship records (read-only).</p><h3>Follow requests</h3><div class="admin-record-list">${r.error?`<div class="admin-warning">${adminEsc(r.error.message)}</div>`:(r.data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.status)}</b><small>Requester: ${adminEsc(x.requester_id)}<br>Target: ${adminEsc(x.target_user_id)}<br>${adminEsc(x.created_at)}</small></article>`).join('')||'<div class="admin-empty">No follow requests.</div>'}</div><h3>Recent accepted follows</h3><div class="admin-record-list">${f.error?`<div class="admin-warning">${adminEsc(f.error.message)}</div>`:(f.data||[]).map(x=>`<article class="admin-record"><small>${adminEsc(x.follower_id)} → ${adminEsc(x.following_id)}<br>${adminEsc(x.created_at)}</small></article>`).join('')||'<div class="admin-empty">No follow records.</div>'}</div>`);return;
    }
    if(section==='safety'){
      const {data,error}=await db.from('abarox_safety_reports').select('id,reporter_id,reported_user_id,conversation_id,reason,description,status,created_at').order('created_at',{ascending:false}).limit(50);
      adminSet(`<h2>Chat & Safety Center</h2><p class="muted">Only user-submitted reports are available here. Private chats are not browsed.</p><div class="admin-record-list">${error?`<div class="admin-warning">Could not load reports: ${adminEsc(error.message)}</div>`:(data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.reason)} · ${adminEsc(x.status)}</b><small>Report: ${adminEsc(x.id)}<br>Reporter: ${adminEsc(x.reporter_id)}<br>Reported user: ${adminEsc(x.reported_user_id)}<br>Conversation: ${adminEsc(x.conversation_id)}<br>${adminEsc(x.description||'No description')}<br>${adminEsc(x.created_at)}</small><label>Status<select data-report-status="${adminEsc(x.id)}"><option value="pending" ${x.status==='pending'?'selected':''}>Pending</option><option value="under_review" ${x.status==='under_review'?'selected':''}>Under review</option><option value="resolved" ${x.status==='resolved'?'selected':''}>Resolved</option><option value="rejected" ${x.status==='rejected'?'selected':''}>Rejected</option></select></label><div class="admin-record-actions"><button data-save-report="${adminEsc(x.id)}">Save status</button><button data-show-evidence="${adminEsc(x.id)}">View submitted evidence</button></div><div id="evidence-${adminEsc(x.id)}"></div></article>`).join('')||'<div class="admin-empty">No safety reports have been submitted.</div>'}</div>`);return;
    }
    if(section==='notifications'){
      const {data,error}=await db.from('abarox_admin_notifications').select('id,event_type,title,message,related_report_id,is_read,created_at').order('created_at',{ascending:false}).limit(50);
      if(error){adminSet(`<h2>Admin Notifications</h2><div class="admin-warning">${adminEsc(error.message)}</div>`);return;}
      const unread=(data||[]).filter(x=>!x.is_read).length;const badge=document.getElementById('adminUnreadBadge');if(badge){badge.hidden=!unread;badge.textContent=unread;}
      const summary=document.getElementById('adminUnreadSummary');if(summary)summary.textContent=`${unread} unread · separate from user notifications`;
      adminSet(`<h2>Admin Notifications</h2><p class="muted">Founder-only alerts. ${unread} unread.</p><div class="admin-record-list">${(data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.title)} ${x.is_read?'':'· NEW'}</b><small>${adminEsc(x.message)}<br>Type: ${adminEsc(x.event_type)}<br>${adminEsc(x.created_at)}</small><div class="admin-record-actions">${x.is_read?'':`<button data-mark-admin-read="${adminEsc(x.id)}">Mark as read</button>`}${x.related_report_id?`<button data-open-admin-report="${adminEsc(x.related_report_id)}">Open report</button>`:''}</div></article>`).join('')||'<div class="admin-empty">No admin notifications yet.</div>'}</div>`);return;
    }
    if(section==='verification'){
      const {data,error}=await db.from('celebrity_verification_requests').select('id,user_id,status,requested_at,reviewed_at').order('requested_at',{ascending:false}).limit(50);
      adminSet(`<h2>Celebrity Verification</h2><p class="muted">Review requests. Approval actions require a verified badge workflow and are not enabled until its backend is confirmed.</p><div class="admin-record-list">${error?`<div class="admin-warning">${adminEsc(error.message)}</div>`:(data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.status)}</b><small>Request: ${adminEsc(x.id)}<br>User: ${adminEsc(x.user_id)}<br>Requested: ${adminEsc(x.requested_at)}</small></article>`).join('')||'<div class="admin-empty">No verification requests.</div>'}</div>`);return;
    }
    const descriptions={content:'Posts, Reels, reported content, remove/restore and warnings.',competitions:'Competition creation, participants, winners and rewards.',security:'Role assignments, admin activity logs, security events and audit history.',settings:'Maintenance mode, emergency feature controls and platform settings.'};
    const missing={content:'Posts/Reels and content-report tables are not yet present or confirmed in the supplied database schema.',competitions:'Competition, participant and reward tables are not yet present or confirmed.',security:'A dedicated admin audit-log and security-event backend is not yet present. Founder role verification is active.',settings:'Platform-wide settings and emergency feature flags are not yet stored in a secured backend.'};
    adminSet(`<h2>${({content:'Content Management',competitions:'Competition Management',security:'Admin & Security',settings:'Platform Settings'})[section]||'Admin'}</h2><p class="muted">${adminEsc(descriptions[section]||'')}</p><div class="admin-warning">${adminEsc(missing[section]||'This module is not available yet.') } No unsafe or pretend controls are shown.</div>`);
  }
  document.getElementById('openFounderAdmin')?.addEventListener('click',async()=>{if(!await verifyFounderAdmin()){alert('Founder access verify nahi hua.');return;}window.__abaroxFounderAdminVerified=true;navigate('adminPanel');adminShowLanding();});
  document.getElementById('refreshAdminPanel')?.addEventListener('click',()=>{const state=history.state;const section=state?.view==='adminPanel'&&state.adminSection?state.adminSection:null;if(section)adminLoad(section);else adminShowLanding();});
  document.getElementById('adminModuleGrid')?.addEventListener('click',e=>{const b=e.target.closest('[data-admin-section]');if(b)openAdminSection(b.dataset.adminSection,true);});
  adminWorkspace?.addEventListener('input',async e=>{if(e.target.id!=='adminUserSearch')return;const term=e.target.value.trim();const box=document.getElementById('adminUserResults');if(!box)return;if(term.length<2){box.innerHTML='<div class="admin-empty">Type at least 2 characters.</div>';return;}const {data,error}=await yunexSupabase.rpc('search_abarox_profiles',{p_term:term});if(error){box.innerHTML=`<div class="admin-warning">${adminEsc(error.message)}</div>`;return;}box.innerHTML=(data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.full_name)}</b><small>@${adminEsc(x.username)} · ${adminEsc(x.abarox_id||'ID restricted')}<br>Profile: ${adminEsc(x.profile_id)}</small></article>`).join('')||'<div class="admin-empty">No matching profiles.</div>';});
  adminWorkspace?.addEventListener('click',async e=>{
    if(e.target.closest('[data-admin-retry-dashboard]')){adminLoad('dashboard');return;}
    const save=e.target.closest('[data-save-report]');if(save){const id=save.dataset.saveReport;const status=adminWorkspace.querySelector(`[data-report-status="${CSS.escape(id)}"]`)?.value;if(!await verifyFounderAdmin())return alert('Founder verification failed.');const {error}=await yunexSupabase.from('abarox_safety_reports').update({status,reviewed_by:FOUNDER_AUTH_ID,reviewed_at:new Date().toISOString()}).eq('id',id);if(error)alert('Status update failed: '+error.message);else alert('Report status updated.');return;}
    const evidence=e.target.closest('[data-show-evidence]');if(evidence){const id=evidence.dataset.showEvidence;const box=document.getElementById('evidence-'+id);const {data,error}=await yunexSupabase.from('abarox_safety_report_evidence').select('id,original_message_id,sender_id,message_body,message_created_at,captured_at').eq('report_id',id).order('captured_at',{ascending:true});if(box)box.innerHTML=error?`<div class="admin-warning">${adminEsc(error.message)}</div>`:(data||[]).map(x=>`<div class="admin-record"><small>Sender: ${adminEsc(x.sender_id)} · ${adminEsc(x.message_created_at)}</small><p>${adminEsc(x.message_body)}</p></div>`).join('')||'<div class="admin-empty">No message evidence attached.</div>';return;}
    const mark=e.target.closest('[data-mark-admin-read]');if(mark){const {error}=await yunexSupabase.from('abarox_admin_notifications').update({is_read:true}).eq('id',mark.dataset.markAdminRead);if(error)alert(error.message);else openAdminSection('notifications',true);return;}
    const openReport=e.target.closest('[data-open-admin-report]');if(openReport){openAdminSection('safety',true);}
  });

  // All internal navigation uses one delegated handler, including dynamically shown controls.
  document.addEventListener('click', event => {
    const profileButton = event.target.closest('.profile-open');
    if (profileButton) {
      activeSearchedProfile = null;
      activeChatProfileId = null;
      activeDemoUser = {
        name: profileButton.dataset.user || 'ABAROX Creator',
        handle: profileButton.dataset.handle || '@creator_demo'
      };
      document.getElementById('demoName').textContent = activeDemoUser.name;
      document.getElementById('demoHandle').textContent = activeDemoUser.handle;
      const avatarKey = `user:${activeDemoUser.handle}`;
      document.getElementById('demoAvatar').dataset.profileAvatar = avatarKey;
      document.getElementById('chatAvatar').dataset.profileAvatar = avatarKey;
      document.getElementById('demoAvatar').textContent = activeDemoUser.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
      document.getElementById('chatAvatar').textContent = activeDemoUser.name[0].toUpperCase();
      refreshAllProfileAvatars();
      updateChatHeaderIdentity();
      const follow = document.getElementById('followDemo');
      follow.textContent = 'Follow';
      follow.classList.remove('following');
      navigate('demoProfile');
      return;
    }

    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      event.preventDefault();
      navigate(viewButton.dataset.view);
      return;
    }

    if (event.target.closest('#profileShortcut')) {
      navigate('profile');
      return;
    }

    if (event.target.closest('.brand')) {
      event.preventDefault();
      navigate('feed');
      return;
    }

    if (event.target.closest('#followDemo')) {
      if (activeSearchedProfile?.profile_id) {
        handleSearchedProfileFollow();
      } else {
        const button = document.getElementById('followDemo');
        const following = button.classList.toggle('following');
        button.textContent = following ? 'Following' : 'Follow';
      }
      return;
    }

    if (event.target.closest('#messageDemo')) {
      if (activeSearchedProfile?.is_private && !activeSearchedProfile?.viewer_can_message) {
        alert('Private account par message bhejne ke liye pehle follow request accept honi zaroori hai.');
        return;
      }
      if (!activeSearchedProfile?.profile_id) { alert('Demo profile par real messaging available nahi hai. Explore se real ABAROX user search karein.'); return; }
      const chatUser = { name: activeDemoUser.name, handle: activeDemoUser.handle, profileId: activeSearchedProfile.profile_id };
      openSupabaseChat(chatUser).then(opened => { if (opened) navigate('chat'); });
      return;
    }

    if (event.target.closest('#hugButton')) {
      const overlay = document.getElementById('hugOverlay');
      document.getElementById('hugRequestText').textContent = `You sent a Hug request to ${activeDemoUser.name}. Accept it in this local preview to see the animation.`;
      document.getElementById('hugPreview').textContent = '🤗';
      overlay.hidden = false; overlay.dataset.direction = 'outgoing'; return;
    }
    if (event.target.closest('#declineHug')) { document.getElementById('hugOverlay').hidden = true; return; }
    if (event.target.closest('#acceptHug')) {
      const overlay = document.getElementById('hugOverlay'); overlay.hidden = true;
      const gender = (() => { try { return JSON.parse(localStorage.getItem('yunexRegistrationPreview') || '{}').gender || 'female'; } catch (_) { return 'female'; } })();
      const otherGender = 'female'; // Demo recipient profile has no verified private gender data.
      const pair = gender === 'male' && otherGender === 'male' ? '👦🏻🤗👦🏽' : gender === 'female' && otherGender === 'female' ? '👧🏻🤗👧🏽' : '👦🏻🤗👧🏻';
      appendAnimatedReaction('hug', 'Hug', pair); return;
    }
    const reactionButton = event.target.closest('[data-reaction]');
    if (reactionButton) { appendAnimatedReaction(reactionButton.dataset.reaction, reactionButton.innerText.trim(), reactionButton.querySelector('span')?.textContent || 'Reaction'); document.getElementById('reactionTray').hidden = true; return; }
    if(event.target.closest('#openChatList')){renderChatList();const overlay=document.getElementById('chatListOverlay');overlay.hidden=false;const search=document.getElementById('chatListSearch');search.value='';const hint=document.getElementById('chatListHint');if(hint)hint.textContent='Your ABAROX conversations appear here.';return;}
    if(event.target.closest('#closeChatList')){document.getElementById('chatListOverlay').hidden=true;return;}
    const listRow=event.target.closest('.chat-list-row');if(listRow){const user={name:listRow.dataset.chatName,handle:listRow.dataset.chatHandle,profileId:listRow.dataset.profileId};document.getElementById('chatListOverlay').hidden=true;openSupabaseChat(user).then(opened=>{if(opened)navigate('chat');});return;}
    if(event.target.closest('#chatProfileButton')){openChatNicknameEditor();return;}
    if(event.target.closest('#closeChatNickname')){document.getElementById('chatNicknameOverlay').hidden=true;return;}
    if(event.target.closest('#saveChatNickname')){
      const input=document.getElementById('chatNicknameInput');const value=(input?.value||'').trim();
      if(!value){alert('Nickname likhein.');return;}
      if(value.length>30){alert('Nickname 30 characters se chhota rakhein.');return;}
      saveLocalChatNickname(value);updateChatHeaderIdentity();document.getElementById('chatNicknameOverlay').hidden=true;return;
    }
    if(event.target.closest('#removeChatNickname')){saveLocalChatNickname('');updateChatHeaderIdentity();document.getElementById('chatNicknameOverlay').hidden=true;return;}
    if(event.target.closest('#chatMenuButton')){updateChatLockMenu();document.getElementById('chatOptionsOverlay').hidden=false;return;}
    if(event.target.closest('#closeChatOptions')){document.getElementById('chatOptionsOverlay').hidden=true;return;}
    const chatOption=event.target.closest('[data-chat-option]');if(chatOption){document.getElementById('chatOptionsOverlay').hidden=true;const opt=chatOption.dataset.chatOption;if(opt==='lock'){const locks=readChatLocks(),key=chatUserKey(activeDemoUser);if(locks[key]){if(confirm('Remove Chat Lock for '+activeDemoUser.name+'?')){delete locks[key];localStorage.setItem(chatLockStorageKey,JSON.stringify(locks));updateChatLockMenu();alert('Chat lock removed in this local preview.');}}else{const code=prompt('Set a secret code for this chat (at least 4 characters):');if(code&&code.trim().length>=4){hashChatCode(code.trim()).then(hash=>{locks[key]={codeHash:hash,name:activeDemoUser.name,handle:activeDemoUser.handle};localStorage.setItem(chatLockStorageKey,JSON.stringify(locks));updateChatLockMenu();alert('Chat locked and hidden from Chat List. Search with the secret code to open it.');});}else if(code!==null)alert('Code must be at least 4 characters.');}}if(opt==='theme'){const current=document.body.dataset.theme||'dark';saveThemeChoice(current==='light'?'dark':'light');}if(opt==='clear'){if(confirm('Clear all messages from this chat?')){const box=document.getElementById('chatMessages');box.replaceChildren();const empty=document.createElement('div');empty.className='chat-empty-state';empty.textContent='This chat is empty.';box.appendChild(empty);}}if(opt==='block'&&confirm('Block this person?'))alert('Block option selected. Backend blocking is not connected yet.');return;}
    if(event.target.closest('#chatAttachButton')){document.getElementById('chatAttachOverlay').hidden=false;return;}
    if(event.target.closest('#closeChatAttach')){document.getElementById('chatAttachOverlay').hidden=true;return;}
    const attachChoice=event.target.closest('[data-attach]');if(attachChoice){document.getElementById('chatAttachOverlay').hidden=true;const mode=attachChoice.dataset.attach;if(mode==='gallery')document.getElementById('chatGalleryInput').click();if(mode==='camera')document.getElementById('chatCameraInput').click();if(mode==='music'){const input=document.createElement('input');input.type='file';input.accept='audio/*';input.onchange=()=>{const f=input.files[0];if(f){const bubble=document.createElement('div');bubble.className='chat-bubble sent attachment-bubble';const audio=document.createElement('audio');audio.controls=true;audio.src=URL.createObjectURL(f);bubble.appendChild(audio);addMessageMetaSafe(bubble);document.getElementById('chatMessages').appendChild(bubble);}};input.click();}if(mode==='location'){if(navigator.geolocation)navigator.geolocation.getCurrentPosition(pos=>{const bubble=document.createElement('div');bubble.className='chat-bubble sent';bubble.textContent='📍 Location: '+pos.coords.latitude.toFixed(5)+', '+pos.coords.longitude.toFixed(5);addMessageMetaSafe(bubble);document.getElementById('chatMessages').appendChild(bubble);},()=>alert('Location permission denied or unavailable.'));else alert('Location is not supported on this device.');}return;}
    if (event.target.closest('#gamesButton')) { document.getElementById('gamesOverlay').hidden = false; return; }
    if (event.target.closest('#closeGames')) { document.getElementById('gamesOverlay').hidden = true; return; }
    const gameChoice = event.target.closest('.game-choice');
    if (gameChoice) { selectGame(gameChoice.dataset.game); return; }
    if (event.target.closest('#sendGameInvite')) { document.getElementById('gameStatus').textContent = 'Game invitation prepared for ' + activeDemoUser.name + ' · demo only; no notification is sent to another device.'; return; }
    if (event.target.closest('#acceptGameInvite')) { document.getElementById('gameStatus').textContent = 'Invitation accepted in this local preview. Start playing!'; return; }
    if (event.target.closest('#declineGameInvite')) { document.getElementById('gameStatus').textContent = 'Invitation declined in this local preview.'; return; }
    if (event.target.closest('#resetGame')) { resetGames(); return; }
    const cell = event.target.closest('[data-cell]');
    if (cell) { playCell(Number(cell.dataset.cell)); return; }

    const likeButton = event.target.closest('.like-btn');
    if (likeButton) {
      const liked = likeButton.classList.toggle('liked');
      likeButton.firstChild.textContent = liked ? '♥ ' : '♡ ';
      const label = likeButton.querySelector('span');
      if (label) label.textContent = liked ? 'Liked' : 'Like';
    }
  });

  const chatListSearch=document.getElementById('chatListSearch');if(chatListSearch){chatListSearch.addEventListener('input',async()=>{const q=chatListSearch.value.trim();let unlockedKey=null;if(q){const hash=await hashChatCode(q);unlockedKey=Object.entries(readChatLocks()).find(([_,v])=>v.codeHash===hash)?.[0]||null;}renderChatList(q,unlockedKey);document.getElementById('chatListHint').textContent=unlockedKey?'Secret code matched. Tap the unlocked chat to open it.':'Your ABAROX conversations appear here.';});chatListSearch.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});}

  // Android/browser Back: go to the previous YUNEX screen, not out of the site.
  window.addEventListener('popstate', event => {
    if (currentView === 'chat' && chatKeyboardHistoryEntry) {
      chatKeyboardHistoryEntry = false;
      const input = document.getElementById('chatInput');
      if (input) input.blur();
      syncVisibleViewport();
      return;
    }
    if (event.state && event.state.yunex && event.state.view) {
      renderView(event.state.view);
      if (event.state.view === 'adminPanel') {
        if (!window.__abaroxFounderAdminVerified) { renderView('profile'); return; }
        if (event.state.adminSection) adminLoad(event.state.adminSection);
        else adminShowLanding();
      }
      return;
    }
    if (currentView === 'feed') {
      const now = Date.now();
      if (exitWarningAt && now - exitWarningAt <= 2000) return;
      exitWarningAt = now;
      history.pushState({ yunex: true, view: 'feed' }, '', location.pathname + location.search + '#feed');
      let toast = document.getElementById('exitToast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'exitToast';
        toast.className = 'exit-toast';
        toast.textContent = 'Exit ke liye dobara Back dabayein';
        document.body.appendChild(toast);
      }
      toast.classList.add('show');
      window.setTimeout(() => toast.classList.remove('show'), 1800);
    } else {
      renderView('feed');
    }
  });

  const chatInputForFocus = document.getElementById('chatInput');
  if (chatInputForFocus) {
    chatInputForFocus.addEventListener('focus', () => {
      syncVisibleViewport();
      requestAnimationFrame(() => {
        const box = document.getElementById('chatMessages');
        if (box) box.scrollTop = box.scrollHeight;
      });
    });
  }

  const fileInput = document.getElementById('mediaFile');
  if (fileInput) fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    const preview = document.getElementById('preview');
    preview.innerHTML = '';
    if (!file) return;
    const element = document.createElement(file.type.startsWith('video/') ? 'video' : 'img');
    element.src = URL.createObjectURL(file);
    if (element.tagName === 'VIDEO') element.controls = true;
    preview.appendChild(element);
  });

  const demoPost = document.getElementById('demoPost');
  if (demoPost) demoPost.addEventListener('click', () => {
    const message = document.getElementById('uploadMessage');
    message.hidden = false;
    message.textContent = fileInput.files.length
      ? 'Local preview ready. This file has not been uploaded or published.'
      : 'Choose a photo or video first to preview it.';
  });

  // Supabase Authentication integration. Existing non-auth YUNEX features remain unchanged.
  const registrationForm = document.getElementById('yunexRegisterForm');
  const loginForm = document.getElementById('yunexLoginForm');
  const registrationFeedback = document.getElementById('registrationFeedback');
  const loginFeedback = document.getElementById('loginFeedback');
  const registerModeButton = document.getElementById('showRegisterMode');
  const loginModeButton = document.getElementById('showLoginMode');
  const authSessionPanel = document.getElementById('authSessionPanel');
  const authSessionText = document.getElementById('authSessionText');
  let authActionBusy = false;

  try {
    if (window.supabase?.createClient && window.YUNEX_SUPABASE_URL && window.YUNEX_SUPABASE_PUBLISHABLE_KEY) {
      yunexSupabase = window.supabase.createClient(
        window.YUNEX_SUPABASE_URL,
        window.YUNEX_SUPABASE_PUBLISHABLE_KEY,
        { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
      );
    }
  } catch (error) {
    console.error('ABAROX Supabase initialization failed:', error);
  }

  function setAuthFeedback(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle('validation-error', !!isError);
  }
  function setAuthMode(mode) {
    const registering = mode === 'register';
    if (registrationForm) registrationForm.hidden = !registering;
    if (loginForm) loginForm.hidden = registering;
    if (registerModeButton) registerModeButton.classList.toggle('active', registering);
    if (loginModeButton) loginModeButton.classList.toggle('active', !registering);
  }
  if (registerModeButton) registerModeButton.addEventListener('click', () => setAuthMode('register'));
  if (loginModeButton) loginModeButton.addEventListener('click', () => setAuthMode('login'));

  document.querySelectorAll('#feed .welcome-actions [data-view="account"]').forEach(button => {
    button.addEventListener('click', () => {
      setAuthMode(button.dataset.authMode === 'login' ? 'login' : 'register');
    });
  });

  document.querySelectorAll('[data-toggle-password]').forEach(button => button.addEventListener('click', () => {
    const field = document.getElementById(button.dataset.togglePassword); if (!field) return;
    field.type = field.type === 'password' ? 'text' : 'password';
    button.setAttribute('aria-label', field.type === 'password' ? 'Show password' : 'Hide password');
    button.textContent = field.type === 'password' ? '◉' : '◎';
  }));

  const mobileField = document.getElementById('regMobile');
  if (mobileField) mobileField.addEventListener('input', () => { mobileField.value = mobileField.value.replace(/\D/g, '').slice(0, 10); });

  async function syncAuthenticatedProfile(user) {
    if (!yunexSupabase || !user?.id) return;
    const meta = user.user_metadata || {};
    const profilePatch = {};
    if (typeof meta.full_name === 'string' && meta.full_name.trim()) profilePatch.full_name = meta.full_name.trim();
    if (typeof meta.username === 'string' && meta.username.trim()) profilePatch.username = meta.username.trim();
    if (Object.keys(profilePatch).length) {
      // Update only known profile columns. Never write yunex_id: the database trigger owns it.
      const { error } = await yunexSupabase.from('profiles').update(profilePatch).eq('id', user.id);
      if (error) console.warn('ABAROX profile sync was not completed:', error.message);
    }
    if (typeof meta.phone_number === 'string' && /^[0-9]{10}$/.test(meta.phone_number)) {
      // user_private_details row is created by the existing database setup; update only its known phone column.
      const { error } = await yunexSupabase.from('user_private_details')
        .update({ phone_number: meta.phone_number }).eq('user_id', user.id);
      if (error) console.warn('ABAROX private phone sync was not completed:', error.message);
    }
  }

  const FOUNDER_AUTH_ID = '84293736-9358-4c8d-ae27-48eda6e4cb1c';

  async function refreshYunexId(user) {
    const idElement = document.getElementById('founderId');
    if (!idElement) return;
    if (!user || !yunexSupabase) { idElement.textContent = 'Login to view your Account ID'; return; }
    idElement.textContent = 'Loading Account ID…';
    try {
      const { data, error } = await yunexSupabase.from('profiles')
        .select('yunex_id').eq('id', user.id).maybeSingle();
      if (error) throw error;
      idElement.textContent = data?.yunex_id || 'Account ID not available yet';
    } catch (error) {
      console.warn('Could not load Account ID:', error.message);
      idElement.textContent = 'Account ID could not be loaded';
    }
  }

  async function refreshCurrentProfileFollowCounts(user) {
    const stats = document.querySelectorAll('#profile .founder-stats b');
    if (!stats.length) return;
    if (!user || !yunexSupabase) {
      if (stats[1]) stats[1].textContent = '0';
      if (stats[2]) stats[2].textContent = '0';
      return;
    }

    try {
      const [followersResult, followingResult] = await Promise.all([
        yunexSupabase.from('follows')
          .select('follower_id', { count: 'exact', head: true })
          .eq('following_id', user.id),
        yunexSupabase.from('follows')
          .select('following_id', { count: 'exact', head: true })
          .eq('follower_id', user.id)
      ]);

      if (followersResult.error) throw followersResult.error;
      if (followingResult.error) throw followingResult.error;
      if (stats[1]) stats[1].textContent = String(followersResult.count ?? 0);
      if (stats[2]) stats[2].textContent = String(followingResult.count ?? 0);
    } catch (error) {
      // Keep the existing profile usable if count visibility is restricted.
      console.warn('Could not load profile follow counts:', error.message);
    }
  }

  async function loadCurrentAccountProfile(user) {
    currentProfileAuthUser = user || null;
    const nameEl = document.getElementById('founderName');
    const handleEl = document.getElementById('founderHandle');
    const bioEl = document.getElementById('founderBio');
    const founderBadge = document.getElementById('founderCrownBadge');
    const personalFounderBadge = document.getElementById('founderPersonalBadge');
    const verified = document.querySelector('#profile .founder-verified');
    const editButton = document.getElementById('editFounderProfile');
    const photoEdit = document.querySelector('#profile .photo-edit');
    const settingsButton = document.getElementById('founderSettings');
    const photo = document.getElementById('founderPhoto');

    if (!user) {
      const adminEntry = document.getElementById('openFounderAdmin');
      if (adminEntry) adminEntry.hidden = true;
      window.__abaroxFounderAdminVerified = false;
      refreshCurrentProfileFollowCounts(null);
      currentAccountIsPrivate = false;
      if (nameEl) nameEl.textContent = 'Login to view your profile';
      if (handleEl) handleEl.textContent = '';
      if (bioEl) bioEl.textContent = '';
      if (founderBadge) founderBadge.hidden = true;
      if (personalFounderBadge) personalFounderBadge.hidden = true;
      if (verified) verified.hidden = true;
      if (editButton) editButton.hidden = true;
      if (photoEdit) photoEdit.hidden = true;
      if (settingsButton) settingsButton.hidden = true;
      if (photo) { photo.dataset.profileAvatar = ''; photo.textContent = '?'; }
      return;
    }

    const isFounder = user.id === FOUNDER_AUTH_ID;
    const adminEntry = document.getElementById('openFounderAdmin');
    if (adminEntry) adminEntry.hidden = !isFounder;
    window.__abaroxFounderAdminVerified = false;
    if (isFounder && yunexSupabase) {
      yunexSupabase.rpc('is_abarox_founder').then(({ data, error }) => {
        const allowed = !error && data === true;
        window.__abaroxFounderAdminVerified = allowed;
        if (adminEntry) adminEntry.hidden = !allowed;
        if (!allowed && currentView === 'adminPanel') renderView('profile');
      }).catch(() => { window.__abaroxFounderAdminVerified = false; if (adminEntry) adminEntry.hidden = true; });
    }
    const photoKey = isFounder ? 'founder' : `user:${user.id}`;
    if (founderBadge) founderBadge.hidden = !isFounder;
    if (personalFounderBadge) personalFounderBadge.hidden = !isFounder;
    if (verified) verified.hidden = !isFounder;
    if (editButton) editButton.hidden = false;
    if (photoEdit) photoEdit.hidden = false;
    if (settingsButton) settingsButton.hidden = false;

    // Birthday, Special Days, privacy and password settings are common to
    // every account. Only the optional Founder contact preview is restricted.
    const founderOnlyFields = ['founderAccountMobile','founderAccountEmail','saveFounderContact'];
    founderOnlyFields.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const target = el.closest('label') || el;
      target.hidden = !isFounder;
    });
    const settingsDialog = document.querySelector('#founderDatesOverlay .founder-edit-dialog');
    if (settingsDialog) settingsDialog.querySelectorAll('h4').forEach(h => {
      if (/Founder contact/i.test(h.textContent)) h.hidden = !isFounder;
    });

    if (photo) {
      photo.dataset.profileAvatar = photoKey;
      photo.dataset.remoteAvatar = 'false';
    }
    if (!yunexSupabase) return;

    try {
      const { data, error } = await yunexSupabase.from('profiles')
        .select('full_name, username, bio, yunex_id, avatar_path, is_private')
        .eq('id', user.id).maybeSingle();
      if (error) throw error;

      currentAccountIsPrivate = !!data?.is_private;
      const privacyToggle = document.getElementById('privateAccountToggle');
      if (privacyToggle) privacyToggle.checked = currentAccountIsPrivate;
      const fullName = data?.full_name || user.user_metadata?.full_name ||
        (isFounder ? founderDefaults.name : 'ABAROX User');
      const username = data?.username || user.user_metadata?.username ||
        (isFounder ? 'amanbareth' : '');
      const bio = data?.bio || user.user_metadata?.bio ||
        (isFounder ? founderDefaults.bio : 'Welcome to your profile.');

      if (nameEl) nameEl.textContent = fullName;
      if (handleEl) handleEl.textContent = username ? '@' + username.replace(/^@/, '') : '';
      if (bioEl) bioEl.textContent = bio;
      const idEl = document.getElementById('founderId');
      if (idEl) idEl.textContent = data?.yunex_id || 'Account ID not available yet';

      if (photo) {
        const fallback = fullName.split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
        photo.textContent = fallback || '?';
        if (data?.avatar_path) {
          const url = /^https?:\/\//i.test(data.avatar_path)
            ? data.avatar_path
            : (yunexSupabase.storage.from('avatars').getPublicUrl(data.avatar_path).data?.publicUrl || '');
          if (url) {
            photo.innerHTML = '';
            const img = document.createElement('img');
            img.className = 'profile-avatar-image';
            img.alt = 'Profile photo';
            img.referrerPolicy = 'no-referrer';
            img.src = url + (url.includes('?') ? '&' : '?') + 'v=' + Date.now();
            photo.appendChild(img);
            photo.dataset.remoteAvatar = 'true';
          }
        } else {
          renderProfileAvatar(photo, photoKey, fallback || '?');
        }
      }
      const title = document.querySelector('#profile .founder-notice');
      if (title) title.hidden = true;
      await refreshCurrentProfileFollowCounts(user);
      if (isFounder) {
        founderProfile = { name: fullName, handle: '@' + username.replace(/^@/, ''), bio };
        try { localStorage.setItem('yunexFounderProfile', JSON.stringify(founderProfile)); } catch (_) {}
      }
    } catch (error) {
      console.warn('Could not load this account profile:', error.message);
      if (nameEl) nameEl.textContent = 'Profile could not be loaded';
      if (handleEl) handleEl.textContent = '';
      if (bioEl) bioEl.textContent = 'Check profiles table permissions (RLS) in Supabase.';
    }
  }

  function themeStorageKey(userId) { return `abarox:theme:${userId || 'guest'}`; }
  function applyTheme(theme) {
    const chosen = theme === 'light' ? 'light' : 'dark';
    document.body.dataset.theme = chosen;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = chosen === 'light' ? '#f4f7fc' : '#070b14';
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.classList.toggle('selected', button.dataset.themeChoice === chosen));
  }
  function loadThemeForAccount(userId) {
    let theme = 'dark';
    try { theme = localStorage.getItem(themeStorageKey(userId)) || localStorage.getItem('abarox:theme:last') || 'dark'; } catch (_) {}
    applyTheme(theme);
  }
  function saveThemeChoice(theme) {
    const chosen = theme === 'light' ? 'light' : 'dark';
    try {
      localStorage.setItem(themeStorageKey(window.__abaroxCurrentUserId || 'guest'), chosen);
      localStorage.setItem('abarox:theme:last', chosen);
    } catch (_) { /* keep the selected theme active for this session */ }
    applyTheme(chosen);
  }
  loadThemeForAccount(window.__abaroxCurrentUserId || null);
  document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => saveThemeChoice(button.dataset.themeChoice)));

  function renderAuthSession(user) {
    window.__abaroxCurrentUserId = user?.id || null;
    currentProfileAuthUser = user || null;
    if (user) startGlobalPresence(user.id);
    if (!user) {
      if (activeChatRealtimeChannel && yunexSupabase) yunexSupabase.removeChannel(activeChatRealtimeChannel);
      if (activeChatPresenceChannel && yunexSupabase) yunexSupabase.removeChannel(activeChatPresenceChannel);
      activeChatRealtimeChannel = null; activeChatPresenceChannel = null; activePresenceUserId = null; activePresenceTargetUserId = null; activeChatConversationId = null; activeChatProfileId = null;
    }
    loadThemeForAccount(window.__abaroxCurrentUserId);
    if (typeof loadAccountSettings === 'function') loadAccountSettings();
    const welcomePoster = document.querySelector('#feed .welcome');
    if (welcomePoster) welcomePoster.hidden = !!user;
    if (authSessionPanel) {
      authSessionPanel.hidden = !user;
      if (user && authSessionText) authSessionText.textContent = `Signed in as ${user.email || 'ABAROX user'}.`;
    }
    refreshYunexId(user);
    loadCurrentAccountProfile(user);
  }

  function enterHomeAfterAuth() {
    setAuthMode('register');
    if (currentView !== 'feed') {
      history.replaceState({ yunex: true, view: 'feed' }, '', location.pathname + location.search);
      renderView('feed');
    }
  }

  if (!yunexSupabase) {
    setAuthFeedback(registrationFeedback, 'Supabase load nahi hua. Internet connection aur supabase-config.js check karein.', true);
    setAuthFeedback(loginFeedback, 'Supabase load nahi hua. Internet connection aur configuration check karein.', true);
  } else {
    yunexSupabase.auth.getSession().then(({ data, error }) => {
      if (error) console.warn('Could not read YUNEX session:', error.message);
      const user = data?.session?.user || null;
      renderAuthSession(user);
      if (user) enterHomeAfterAuth();
    });
    yunexSupabase.auth.onAuthStateChange((eventName, session) => {
      const user = session?.user || null;
      renderAuthSession(user);
      // TOKEN_REFRESHED / USER_UPDATED can occur when Android returns from
      // the system photo picker. Only a real sign-in should force Home Feed.
      if (user && eventName === 'SIGNED_IN') enterHomeAfterAuth();
    });
  }

  if (registrationForm) registrationForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (authActionBusy) return;
    const fullName = document.getElementById('regFullName').value.trim();
    const email = document.getElementById('regEmail').value.trim().toLowerCase();
    const mobile = document.getElementById('regMobile').value;
    const pass = document.getElementById('regPassword').value;
    const confirm = document.getElementById('regConfirmPassword').value;
    const username = document.getElementById('regUsername').value.trim();
    const gender = registrationForm.querySelector('input[name="regGender"]:checked');
    const celebrity = document.getElementById('celebrityCheck').checked;
    let message = '';
    if (fullName.length < 2) message = 'Full name kam se kam 2 characters ka hona chahiye.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) message = 'Valid email address enter karein.';
    else if (!/^[0-9]{10}$/.test(mobile)) message = 'Mobile number exactly 10 digits ka hona chahiye.';
    else if (pass.length < 8 || !/[A-Za-z]/.test(pass) || !/[0-9]/.test(pass)) message = 'Password kam se kam 8 characters ka ho aur letters + digits dono hon.';
    else if (pass !== confirm) message = 'Password aur Confirm Password match nahi karte.';
    else if (!/^[A-Za-z0-9_.]{3,24}$/.test(username)) message = 'Username 3–24 characters ka ho; letters, numbers, _ aur . allowed hain.';
    else if (!gender) message = 'Please Male ya Female select karein.';
    if (message) { setAuthFeedback(registrationFeedback, message, true); return; }
    if (!yunexSupabase) { setAuthFeedback(registrationFeedback, 'Supabase connection available nahi hai. Page reload karke dobara try karein.', true); return; }

    authActionBusy = true;
    const submitButton = document.getElementById('demoRegister');
    if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Creating account…'; }
    setAuthFeedback(registrationFeedback, 'Supabase par account create ho raha hai…');
    try {
      const { data, error } = await yunexSupabase.auth.signUp({
        email,
        password: pass,
        options: {
          // Keep the existing GitHub Pages project path (/YUNEX/) in the confirmation redirect.
          emailRedirectTo: new URL('./', window.location.href).toString(),
          data: {
            full_name: fullName,
            username,
            phone_number: mobile,
            celebrity_request: celebrity,
            // Gender is deliberately not sent to public profile metadata.
          }
        }
      });
      if (error) throw error;

      // Existing database trigger must generate yunex_id and the default role.
      // The client deliberately does not insert profiles, roles, or Account IDs.
      if (data?.session?.user) {
        await syncAuthenticatedProfile(data.session.user);
        renderAuthSession(data.session.user);
        enterHomeAfterAuth();
        setAuthFeedback(registrationFeedback, 'Account create ho gaya! Welcome to ABAROX.');
      } else {
        setAuthFeedback(registrationFeedback, 'Registration request successful. Email confirmation required ho sakta hai—apna inbox check karein. Confirmation ke baad isi email aur password se Login karein.');
      }

      // Keep only the existing local preview behavior for the private animation preference.
      // No password or OTP is stored in localStorage.
      try {
        localStorage.setItem('yunexRegistrationPreview', JSON.stringify({
          username, gender: gender.value, celebrityRequest: celebrity, status: 'preview-only'
        }));
        // Preserve the original on-device Celebrity pending-request preview.
        if (celebrity) {
          const requests = JSON.parse(localStorage.getItem('yunexCelebrityRequests') || '[]');
          requests.push({ username, createdAt: new Date().toISOString(), status: 'pending' });
          localStorage.setItem('yunexCelebrityRequests', JSON.stringify(requests));
        }
      } catch (_) {}
      document.getElementById('regPassword').value = '';
      document.getElementById('regConfirmPassword').value = '';
    } catch (error) {
      const msg = error?.message || 'Registration failed. Please try again.';
      setAuthFeedback(registrationFeedback, msg, true);
    } finally {
      authActionBusy = false;
      if (submitButton) { submitButton.disabled = false; submitButton.textContent = 'Create account'; }
    }
  });

  if (loginForm) loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (authActionBusy) return;
    const email = document.getElementById('loginEmail').value.trim().toLowerCase();
    const password = document.getElementById('loginPassword').value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      setAuthFeedback(loginFeedback, 'Registered email aur password dono bharein.', true); return;
    }
    if (!yunexSupabase) { setAuthFeedback(loginFeedback, 'Supabase connection available nahi hai. Page reload karke dobara try karein.', true); return; }
    authActionBusy = true;
    const button = document.getElementById('yunexLoginButton');
    if (button) { button.disabled = true; button.textContent = 'Logging in…'; }
    setAuthFeedback(loginFeedback, 'Supabase se login ho raha hai…');
    try {
      const { data, error } = await yunexSupabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await syncAuthenticatedProfile(data.user);
      renderAuthSession(data.user);
      setAuthFeedback(loginFeedback, `Login successful. Welcome to ABAROX, ${data.user.user_metadata?.full_name || data.user.email}.`);
      document.getElementById('loginPassword').value = '';
      enterHomeAfterAuth();
    } catch (error) {
      setAuthFeedback(loginFeedback, error?.message || 'Login failed. Please check your email and password.', true);
    } finally {
      authActionBusy = false;
      if (button) { button.disabled = false; button.textContent = 'Login to ABAROX'; }
    }
  });

  async function yunexLogout() {
    if (!yunexSupabase) return;
    const feedback = document.getElementById('profileLogoutFeedback');
    const { error } = await yunexSupabase.auth.signOut();
    if (error) {
      if (feedback) feedback.textContent = `Logout error: ${error.message}`;
      else if (authSessionText) authSessionText.textContent = `Logout error: ${error.message}`;
      return;
    }
    renderAuthSession(null);
    const settingsOverlay = document.getElementById('founderDatesOverlay');
    if (settingsOverlay) settingsOverlay.hidden = true;
    setAuthMode('login');
    setAuthFeedback(loginFeedback, 'You have been logged out.');
    enterHomeAfterAuth();
  }
  const logoutButton = document.getElementById('yunexLogoutButton');
  if (logoutButton) logoutButton.addEventListener('click', yunexLogout);
  const profileLogoutButton = document.getElementById('yunexProfileLogoutButton');
  if (profileLogoutButton) profileLogoutButton.addEventListener('click', yunexLogout);

  const forgotPasswordButton = document.getElementById('forgotPasswordButton');
  if (forgotPasswordButton) forgotPasswordButton.addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthFeedback(loginFeedback, 'Pehle registered email address enter karein.', true); return;
    }
    if (!yunexSupabase) { setAuthFeedback(loginFeedback, 'Supabase connection available nahi hai.', true); return; }
    const { error } = await yunexSupabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    setAuthFeedback(loginFeedback, error ? error.message : 'Password reset link email par bhej diya gaya hai. Inbox check karein.', !!error);
  });

  // Founder password changes use the currently authenticated Supabase session.
  const changeFounderPassword = document.getElementById('changeFounderPassword');
  if (changeFounderPassword) changeFounderPassword.addEventListener('click', async () => {
    const pass = document.getElementById('founderNewPassword')?.value || '';
    const confirm = document.getElementById('founderConfirmPassword')?.value || '';
    if (!pass || !confirm) { alert('Dono password fields bharein.'); return; }
    if (pass.length < 8 || !/[A-Za-z]/.test(pass) || !/[0-9]/.test(pass)) { alert('Password kam se kam 8 characters ka ho aur letters + digits dono hon.'); return; }
    if (pass !== confirm) { alert('Dono passwords match nahi kar rahe.'); return; }
    if (!yunexSupabase) { alert('Supabase connection available nahi hai.'); return; }
    const { data } = await yunexSupabase.auth.getSession();
    if (!data?.session) { alert('Pehle Founder account se Login karein.'); setAuthMode('login'); navigate('account'); return; }
    const { error } = await yunexSupabase.auth.updateUser({ password: pass });
    document.getElementById('founderNewPassword').value = '';
    document.getElementById('founderConfirmPassword').value = '';
    if (error) alert(`Password update nahi hua: ${error.message}`);
  });


  document.querySelectorAll('.category-grid button').forEach(button => {
    button.addEventListener('click', () => {
      document.getElementById('exploreSearch').value = button.innerText.replace(/[^\w\s]/g, '').trim();
    });
  });

  // Search uses a security-definer RPC so private profiles can appear as a
  // limited preview without exposing their bio or ABAROX ID before approval.
  const exploreSearch = document.getElementById('exploreSearch');
  const exploreResults = document.getElementById('exploreSearchResults');
  let exploreSearchTimer = null;

  function setDemoProfileStats(profile) {
    const stats = document.querySelectorAll('#demoProfile .demo-profile-stats b');
    if (stats[0]) stats[0].textContent = '0'; // Posts table has not been created yet.
    if (stats[1]) stats[1].textContent = String(profile.follower_count ?? 0);
    if (stats[2]) stats[2].textContent = String(profile.following_count ?? 0);
  }

  async function refreshSearchedProfileFollowState() {
    const profile = activeSearchedProfile;
    const button = document.getElementById('followDemo');
    const messageButton = document.getElementById('messageDemo');
    if (!profile || !profile.profile_id || !button || !yunexSupabase) return;
    const { data: sessionData } = await yunexSupabase.auth.getSession();
    const viewer = sessionData?.session?.user;
    if (!viewer) {
      button.disabled = false;
      button.textContent = 'Follow';
      button.classList.remove('following');
      profile.viewer_can_message = !profile.is_private;
      if (messageButton) messageButton.disabled = !!profile.is_private;
      return;
    }
    if (viewer.id === profile.profile_id) {
      button.textContent = 'Your Profile';
      button.disabled = true;
      if (messageButton) messageButton.hidden = true;
      profile.viewer_can_message = false;
      return;
    }
    if (messageButton) messageButton.hidden = false;

    const { data: followsData, error: followsError } = await yunexSupabase
      .from('follows').select('follower_id')
      .eq('follower_id', viewer.id).eq('following_id', profile.profile_id).maybeSingle();
    if (followsError) throw followsError;
    const isFollowing = !!followsData;
    let isPending = false;
    if (profile.is_private && !isFollowing) {
      const { data: requestData, error: requestError } = await yunexSupabase
        .from('follow_requests').select('id,status')
        .eq('requester_id', viewer.id).eq('target_user_id', profile.profile_id)
        .eq('status', 'pending').maybeSingle();
      if (requestError) throw requestError;
      isPending = !!requestData;
    }
    profile.viewer_can_message = !profile.is_private || isFollowing;
    button.disabled = false;
    button.classList.toggle('following', isFollowing);
    button.textContent = isFollowing ? 'Following' : (isPending ? 'Requested' : (profile.is_private ? 'Request to Follow' : 'Follow'));
    if (messageButton) messageButton.disabled = !profile.viewer_can_message;
  }

  async function handleSearchedProfileFollow() {
    const profile = activeSearchedProfile;
    const button = document.getElementById('followDemo');
    if (!profile || !button || !yunexSupabase) return;
    const { data: sessionData, error: sessionError } = await yunexSupabase.auth.getSession();
    if (sessionError) { alert('Login session check nahi ho saka: ' + sessionError.message); return; }
    const viewer = sessionData?.session?.user;
    if (!viewer) { alert('Follow karne ke liye pehle login karein.'); setAuthMode('login'); navigate('account'); return; }
    if (viewer.id === profile.profile_id) return;
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = 'Please wait…';
    try {
      const { data: existingFollow, error: followReadError } = await yunexSupabase
        .from('follows').select('follower_id')
        .eq('follower_id', viewer.id).eq('following_id', profile.profile_id).maybeSingle();
      if (followReadError) throw followReadError;

      if (existingFollow) {
        const { error } = await yunexSupabase.from('follows').delete()
          .eq('follower_id', viewer.id).eq('following_id', profile.profile_id);
        if (error) throw error;
      } else if (profile.is_private) {
        const { data: pending, error: pendingError } = await yunexSupabase
          .from('follow_requests').select('id')
          .eq('requester_id', viewer.id).eq('target_user_id', profile.profile_id)
          .eq('status', 'pending').maybeSingle();
        if (pendingError) throw pendingError;
        if (pending) {
          const { error } = await yunexSupabase.from('follow_requests').delete().eq('id', pending.id);
          if (error) throw error;
        } else {
          const { error } = await yunexSupabase.from('follow_requests').insert({
            requester_id: viewer.id, target_user_id: profile.profile_id, status: 'pending'
          });
          if (error) throw error;
        }
      } else {
        const { error } = await yunexSupabase.from('follows').insert({
          follower_id: viewer.id, following_id: profile.profile_id
        });
        if (error) throw error;
      }
      await refreshSearchedProfileFollowState();
    } catch (error) {
      console.warn('Follow action failed:', error.message);
      alert('Follow action nahi ho saka: ' + error.message);
      button.textContent = originalText;
    } finally {
      button.disabled = false;
    }
  }

  async function openSearchedProfile(profile) {
    if (!profile || !profile.profile_id) return;
    activeSearchedProfile = { ...profile, viewer_can_message: !profile.is_private || !!profile.abarox_id };
    activeChatProfileId = profile.profile_id;
    const name = profile.full_name || 'ABAROX User';
    const handle = profile.is_private && !profile.abarox_id ? '@private_account' : '@' + (profile.username || 'user');
    activeDemoUser = { name, handle };

    const nameEl = document.getElementById('demoName');
    const handleEl = document.getElementById('demoHandle');
    const bioEl = document.getElementById('demoBio');
    const idEl = document.getElementById('demoAccountId');
    const avatarEl = document.getElementById('demoAvatar');
    const founderBadge = document.getElementById('demoFounderBadge');
    const messageButton = document.getElementById('messageDemo');

    if (nameEl) nameEl.textContent = name;
    if (handleEl) handleEl.textContent = handle;
    if (bioEl) bioEl.textContent = profile.is_private && !profile.abarox_id
      ? 'This account is private. Send a follow request to see more.' : 'Loading profile…';
    if (idEl) idEl.textContent = profile.abarox_id || (profile.is_private ? '' : 'ID unavailable');
    if (idEl) idEl.parentElement.hidden = profile.is_private && !profile.abarox_id;
    if (avatarEl) {
      avatarEl.dataset.profileAvatar = `user:${profile.profile_id}`;
      avatarEl.dataset.remoteAvatar = 'false';
      avatarEl.innerHTML = '';
      avatarEl.textContent = name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
      renderProfileAvatar(avatarEl, `user:${profile.profile_id}`, name.slice(0, 1).toUpperCase());
    }
    if (founderBadge) founderBadge.hidden = !(profile.profile_id === FOUNDER_AUTH_ID && (!profile.abarox_id || profile.abarox_id === 'ABX-000001'));
    if (messageButton) messageButton.hidden = false;
    setDemoProfileStats(profile);

    if (avatarEl && profile.avatar_path && yunexSupabase) {
      const publicUrl = /^https?:\/\//i.test(profile.avatar_path)
        ? profile.avatar_path
        : yunexSupabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data?.publicUrl;
      if (publicUrl) {
        avatarEl.dataset.remoteAvatar = 'true';
        let remoteImage = avatarEl.querySelector('img.profile-avatar-image');
        if (!remoteImage) {
          avatarEl.textContent = '';
          remoteImage = document.createElement('img');
          remoteImage.className = 'profile-avatar-image';
          remoteImage.alt = `${name} profile photo`;
          remoteImage.referrerPolicy = 'no-referrer';
          avatarEl.appendChild(remoteImage);
        }
        remoteImage.src = publicUrl;
      }
    }

    // RLS permits this detail read only for public profiles, the owner, or an
    // accepted follower. A locked private profile remains a limited preview.
    if (!profile.is_private || profile.abarox_id) {
      const { data: detail, error } = await yunexSupabase.from('profiles')
        .select('bio,username,yunex_id').eq('id', profile.profile_id).maybeSingle();
      if (!error && detail) {
        if (bioEl) bioEl.textContent = detail.bio || 'No bio added yet.';
        if (handleEl) handleEl.textContent = '@' + (detail.username || 'user');
        if (idEl) idEl.textContent = detail.yunex_id || profile.abarox_id || 'ID unavailable';
        if (idEl) idEl.parentElement.hidden = false;
      } else if (error) console.warn('Profile detail read was limited by RLS:', error.message);
    }
    activeDemoUser={name,handle:'@'+(profile.username||'user')};
    updateChatHeaderIdentity();
    const chatAvatar = document.getElementById('chatAvatar');
    if (chatAvatar) {
      chatAvatar.dataset.profileAvatar = `user:${profile.profile_id}`;
      chatAvatar.textContent = name.slice(0, 1).toUpperCase();
    }
    refreshAllProfileAvatars();
    await refreshSearchedProfileFollowState();
    navigate('demoProfile');
  }

  if (exploreSearch && exploreResults) exploreSearch.addEventListener('input', () => {
    clearTimeout(exploreSearchTimer);
    const rawTerm = exploreSearch.value.trim();
    const term = rawTerm.replace(/^@/, '');
    if (term.length < 2) {
      exploreResults.textContent = 'Username ya ABAROX ID se search karein (kam se kam 2 characters).';
      return;
    }
    exploreResults.textContent = 'Searching…';
    exploreSearchTimer = setTimeout(async () => {
      if (!yunexSupabase) { exploreResults.textContent = 'Search service is unavailable.'; return; }
      try {
        const { data, error } = await yunexSupabase.rpc('search_abarox_profiles', { p_term: term });
        if (error) throw error;
        exploreResults.replaceChildren();
        if (!data?.length) {
          exploreResults.textContent = 'Koi matching ABAROX profile nahi mila.';
          return;
        }
        data.forEach(profile => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'explore-result-item';
          item.setAttribute('aria-label', `Open ${profile.full_name || 'user'} profile`);
          const name = document.createElement('b'); name.textContent = profile.full_name || 'ABAROX User';
          const username = document.createElement('span');
          username.textContent = profile.is_private && !profile.abarox_id ? 'Private account' : '@' + (profile.username || '');
          const id = document.createElement('small');
          id.textContent = profile.abarox_id || '';
          const counts = document.createElement('small');
          counts.textContent = `0 posts · ${profile.follower_count || 0} followers · ${profile.following_count || 0} following`;
          item.append(name, username, counts);
          if (profile.abarox_id) item.append(id);
          item.addEventListener('click', () => openSearchedProfile(profile));
          exploreResults.appendChild(item);
        });
      } catch (error) {
        exploreResults.textContent = 'Search failed: search_abarox_profiles RPC ya permissions check karein.';
        console.warn('Explore profile search failed:', error.message);
      }
    }, 350);
  });

  function appendAnimatedReaction(kind, label, art) {
    const box = document.createElement('div'); box.className = 'chat-bubble sent yunex-reaction reaction-' + kind;
    const visual = document.createElement('div'); visual.className = 'reaction-art'; visual.textContent = art || ({kiss:'💋',love:'💞',miss:'💔',laugh:'😂',cry:'😭',horror:'👻'}[kind] || '💗');
    const caption = document.createElement('b'); caption.textContent = label;
    box.append(visual, caption); addMessageMetaSafe(box);
    const messages = document.getElementById('chatMessages'); messages.appendChild(box); messages.scrollTop = messages.scrollHeight;
  }
  // Animated reaction launcher is temporarily disabled; no emoji button is injected into the composer.

  // Founder profile: editable local preview. Real identity/permissions remain server-controlled.
  const founderDefaults = { name: 'Aman Bareth', handle: '@amanbareth', bio: 'Building ABAROX — a place to connect, create and win. 🚀' };
  let founderProfile = { ...founderDefaults };
  try {
    const savedFounder = JSON.parse(localStorage.getItem('yunexFounderProfile') || 'null');
    if (savedFounder && typeof savedFounder === 'object') founderProfile = { ...founderDefaults, ...savedFounder };
  } catch (_) {}
  const founderNameEl = document.getElementById('founderName');
  const founderHandleEl = document.getElementById('founderHandle');
  const founderBioEl = document.getElementById('founderBio');
  const founderEditOverlay = document.getElementById('founderEditOverlay');
  function paintFounderProfile() {
    if (founderNameEl) founderNameEl.textContent = founderProfile.name;
    if (founderHandleEl) founderHandleEl.textContent = founderProfile.handle.startsWith('@') ? founderProfile.handle : '@' + founderProfile.handle;
    if (founderBioEl) founderBioEl.textContent = founderProfile.bio || 'Add a bio to introduce yourself.';
    const topName = document.getElementById('topAccountName');
    if (topName) topName.textContent = founderProfile.name;
    const photo = document.getElementById('founderPhoto');
    if (photo && !photo.querySelector('img')) photo.textContent = founderProfile.name.split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
  }
  paintFounderProfile();
  const notificationsButton = document.getElementById('notificationsButton');
  function ensureNotificationsOverlay() {
    let overlay = document.getElementById('abaroxNotificationsOverlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'abaroxNotificationsOverlay';
    overlay.className = 'abarox-notifications-overlay';
    overlay.hidden = true;
    overlay.innerHTML = '<section class="abarox-notifications-panel" role="dialog" aria-modal="true" aria-labelledby="abaroxNotificationsTitle"><header><div><p class="eyebrow">YOUR ACTIVITY</p><h2 id="abaroxNotificationsTitle">Notifications</h2></div><button type="button" id="closeAbaroxNotifications" aria-label="Close">×</button></header><h3>Follow requests</h3><div id="abaroxFollowRequests" class="abarox-notification-list"><p class="muted">Loading…</p></div><h3>Recent notifications</h3><div id="abaroxNotificationItems" class="abarox-notification-list"><p class="muted">Loading…</p></div></section>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', event => { if (event.target === overlay) overlay.hidden = true; });
    overlay.querySelector('#closeAbaroxNotifications').addEventListener('click', () => { overlay.hidden = true; });
    return overlay;
  }

  async function loadNotificationsCenter() {
    if (!yunexSupabase) { alert('Supabase connection available nahi hai.'); return; }
    const { data: sessionData, error: sessionError } = await yunexSupabase.auth.getSession();
    if (sessionError) { alert('Login session check nahi ho saka: ' + sessionError.message); return; }
    const user = sessionData?.session?.user;
    if (!user) { alert('Notifications dekhne ke liye pehle login karein.'); setAuthMode('login'); navigate('account'); return; }
    const overlay = ensureNotificationsOverlay();
    const requestsBox = overlay.querySelector('#abaroxFollowRequests');
    const notificationsBox = overlay.querySelector('#abaroxNotificationItems');
    requestsBox.textContent = 'Loading follow requests…';
    notificationsBox.textContent = 'Loading notifications…';
    overlay.hidden = false;

    try {
      const [{ data: requests, error: requestError }, { data: notifications, error: notificationError }] = await Promise.all([
        yunexSupabase.from('follow_requests').select('id,requester_id,created_at')
          .eq('target_user_id', user.id).eq('status', 'pending').order('created_at', { ascending: false }),
        yunexSupabase.from('notifications').select('id,type,message,created_at,is_read,actor_id')
          .eq('recipient_id', user.id).order('created_at', { ascending: false }).limit(30)
      ]);
      if (requestError) throw requestError;
      if (notificationError) throw notificationError;
      requestsBox.replaceChildren();
      if (!requests?.length) {
        const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No pending follow requests.'; requestsBox.appendChild(empty);
      } else {
        for (const request of requests) {
          let displayName = 'ABAROX User';
          try {
            const { data: requester } = await yunexSupabase.from('profiles')
              .select('full_name,username').eq('id', request.requester_id).maybeSingle();
            if (requester?.full_name) displayName = requester.full_name;
            else if (requester?.username) displayName = '@' + requester.username;
          } catch (_) { /* Private requester identity is intentionally not exposed. */ }
          const row = document.createElement('div'); row.className = 'abarox-notification-row';
          const copy = document.createElement('div'); copy.className = 'abarox-notification-copy';
          const title = document.createElement('b'); title.textContent = displayName;
          const detail = document.createElement('small'); detail.textContent = 'Wants to follow your private account';
          copy.append(title, detail);
          const actions = document.createElement('div'); actions.className = 'abarox-request-actions';
          const accept = document.createElement('button'); accept.type = 'button'; accept.textContent = 'Accept'; accept.className = 'primary';
          const reject = document.createElement('button'); reject.type = 'button'; reject.textContent = 'Decline'; reject.className = 'secondary';
          accept.addEventListener('click', () => respondToFollowRequest(request.id, 'accepted', accept, reject));
          reject.addEventListener('click', () => respondToFollowRequest(request.id, 'rejected', accept, reject));
          actions.append(accept, reject); row.append(copy, actions); requestsBox.appendChild(row);
        }
      }
      notificationsBox.replaceChildren();
      if (!notifications?.length) {
        const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No notifications yet.'; notificationsBox.appendChild(empty);
      } else {
        notifications.forEach(notification => {
          const row = document.createElement('div'); row.className = 'abarox-notification-row' + (notification.is_read ? '' : ' unread');
          const copy = document.createElement('div'); copy.className = 'abarox-notification-copy';
          const message = document.createElement('b'); message.textContent = notification.message || notification.type.replaceAll('_', ' ');
          const date = document.createElement('small'); date.textContent = new Date(notification.created_at).toLocaleString();
          copy.append(message, date); row.appendChild(copy); notificationsBox.appendChild(row);
          if (!notification.is_read) yunexSupabase.from('notifications').update({ is_read: true }).eq('id', notification.id).then(({ error }) => { if (error) console.warn('Could not mark notification read:', error.message); });
        });
      }
      const indicator = notificationsButton?.querySelector('.notification-indicator');
      if (indicator) indicator.hidden = !(notifications || []).some(item => !item.is_read);
    } catch (error) {
      requestsBox.textContent = 'Follow requests load nahi hue: ' + error.message;
      notificationsBox.textContent = 'Notifications load nahi hue.';
    }
  }

  async function respondToFollowRequest(requestId, status, acceptButton, rejectButton) {
    acceptButton.disabled = true; rejectButton.disabled = true;
    try {
      const { error } = await yunexSupabase.from('follow_requests').update({ status })
        .eq('id', requestId).eq('status', 'pending');
      if (error) throw error;
      await loadNotificationsCenter();
    } catch (error) {
      alert('Follow request update nahi hui: ' + error.message);
      acceptButton.disabled = false; rejectButton.disabled = false;
    }
  }
  if (notificationsButton) notificationsButton.addEventListener('click', loadNotificationsCenter);
  const editFounderButton = document.getElementById('editFounderProfile');
  if (editFounderButton) editFounderButton.addEventListener('click', () => {
    document.getElementById('editFounderName').value = document.getElementById('founderName')?.textContent || '';
    document.getElementById('editFounderHandle').value = (document.getElementById('founderHandle')?.textContent || '').replace(/^@/, '');
    document.getElementById('editFounderBio').value = document.getElementById('founderBio')?.textContent || '';
    founderEditOverlay.hidden = false;
  });
  const closeFounderEdit = document.getElementById('closeFounderEdit');
  if (closeFounderEdit) closeFounderEdit.addEventListener('click', () => { founderEditOverlay.hidden = true; });
  if (founderEditOverlay) founderEditOverlay.addEventListener('click', event => { if (event.target === founderEditOverlay) founderEditOverlay.hidden = true; });
  const founderEditForm = document.getElementById('founderEditForm');
  if (founderEditForm) founderEditForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!yunexSupabase) { alert('Supabase connection available nahi hai.'); return; }
    const { data: sessionData } = await yunexSupabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) { alert('Profile update karne ke liye login karein.'); return; }
    const name = document.getElementById('editFounderName').value.trim();
    const username = document.getElementById('editFounderHandle').value.trim().replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
    const bio = document.getElementById('editFounderBio').value;
    if (!name || !/^[A-Za-z0-9_.]{3,24}$/.test(username)) { alert('Valid name aur 3-24 character username enter karein.'); return; }
    const saveButton = founderEditForm.querySelector('button[type=submit]');
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Saving…'; }
    try {
      const { error } = await yunexSupabase.from('profiles').update({ full_name: name, username, bio }).eq('id', user.id);
      if (error) throw error;
      if (user.id === FOUNDER_AUTH_ID) founderProfile = { name, handle: '@' + username, bio };
      if (user.id === FOUNDER_AUTH_ID) { try { localStorage.setItem('yunexFounderProfile', JSON.stringify(founderProfile)); } catch (_) {} }
      await loadCurrentAccountProfile(user);
      founderEditOverlay.hidden = true;
      // Successful saves stay silent; the updated profile is already visible.
    } catch (error) { alert('Profile save nahi hui: ' + error.message); }
    finally { if (saveButton) { saveButton.disabled = false; saveButton.textContent = 'Save changes'; } }
  });
  const founderSettingsButton = document.getElementById('founderSettings');
  const founderPhotoInput=document.getElementById('founderPhotoInput'),photoAdjustOverlay=document.getElementById('photoAdjustOverlay'),photoAdjustPreview=document.getElementById('photoAdjustPreview');
  let pendingPhotoData='',photoTransform={zoom:1,x:50,y:50};

  function paintPhotoPreview(){
    if(photoAdjustPreview){
      photoAdjustPreview.style.objectPosition=`${photoTransform.x}% ${photoTransform.y}%`;
      photoAdjustPreview.style.transform=`scale(${Number(photoTransform.zoom)||1}) rotate(${photoTransform.rotation||0}deg)`;
      photoAdjustPreview.style.transformOrigin='center center';
    }
    const zoomControl=document.getElementById('photoZoom');
    const rotationControl=document.getElementById('photoRotation');
    if(zoomControl)zoomControl.value=String(photoTransform.zoom);
    if(rotationControl)rotationControl.value=String(photoTransform.rotation||0);
  }
  async function applyFounderPhoto(data,t=photoTransform){
    if(!yunexSupabase){alert('Supabase connection available nahi hai.');return false;}
    const { data: sessionData, error: sessionError } = await yunexSupabase.auth.getSession();
    if(sessionError) { alert('Login session check nahi ho saka: ' + sessionError.message); return false; }
    const user = sessionData?.session?.user;
    if(!user){alert('Photo update karne ke liye login karein.');return false;}
    try {
      // Render the chosen crop/zoom/rotation into a real square image before upload.
      const source = new Image();
      source.src = data;
      await new Promise((resolve,reject)=>{ source.onload=resolve; source.onerror=()=>reject(new Error('Photo load nahi ho paayi.')); });
      const size = 640, canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      if(!ctx) throw new Error('Photo editor start nahi ho saka.');
      // First reproduce the preview's object-fit:cover + object-position crop.
      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = size; cropCanvas.height = size;
      const cropCtx = cropCanvas.getContext('2d');
      if(!cropCtx) throw new Error('Photo crop create nahi ho saka.');
      const coverScale = Math.max(size/source.width, size/source.height);
      const drawW = source.width * coverScale, drawH = source.height * coverScale;
      const left = (size-drawW) * (Number(t?.x ?? 50)/100);
      const top = (size-drawH) * (Number(t?.y ?? 50)/100);
      cropCtx.drawImage(source, left, top, drawW, drawH);
      // Then apply the same zoom/rotation shown in the editor preview.
      const radians=(Number(t?.rotation)||0)*Math.PI/180;
      const finalScale=Math.max(1,Number(t?.zoom)||1);
      ctx.fillStyle = '#071426'; ctx.fillRect(0,0,size,size);
      ctx.save(); ctx.translate(size/2,size/2); ctx.rotate(radians); ctx.scale(finalScale,finalScale);
      ctx.drawImage(cropCanvas,-size/2,-size/2,size,size); ctx.restore();
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
      if(!blob) throw new Error('Edited photo create nahi ho paayi.');
      const path = `${user.id}/avatar-${Date.now()}.jpg`;
      const { error: uploadError } = await yunexSupabase.storage.from('avatars').upload(path, blob, { cacheControl:'3600', contentType:'image/jpeg', upsert:false });
      if(uploadError) throw uploadError;
      const { data: updatedRows, error: updateError } = await yunexSupabase.from('profiles').update({ avatar_path:path }).eq('id',user.id).select('id,avatar_path');
      if(updateError || !updatedRows?.length) {
        await yunexSupabase.storage.from('avatars').remove([path]);
        throw updateError || new Error('Profile row update nahi hui. Apni profile update policy check karein.');
      }
      // Clear any stale per-user local preview; Supabase remains the source of truth.
      try { localStorage.removeItem(profilePhotoKey(user.id === FOUNDER_AUTH_ID ? 'founder' : `user:${user.id}`)); } catch(_) {}
      await loadCurrentAccountProfile(user);
      refreshAllProfileAvatars();
      return true;
    } catch(error) {
      console.error('Avatar upload/update failed:', error);
      alert('Photo save nahi hui: ' + (error?.message || error));
      return false;
    }
  }

  if(founderPhotoInput)founderPhotoInput.addEventListener('change',(event)=>{
    event.stopPropagation();
    const file=founderPhotoInput.files&&founderPhotoInput.files[0]; if(!file||!file.type.startsWith('image/'))return;
    const reader=new FileReader(); reader.onload=()=>{pendingPhotoData=String(reader.result||'');photoTransform={zoom:1,x:50,y:50,rotation:0};if(photoAdjustPreview)photoAdjustPreview.src=pendingPhotoData;paintPhotoPreview();if(photoAdjustOverlay){photoAdjustOverlay.hidden=false;document.body.classList.add('photo-adjust-open');}window.scrollTo(0,0);}; reader.onerror=()=>alert('Selected photo read nahi ho paayi. Dusri photo try karein.'); reader.readAsDataURL(file); founderPhotoInput.value='';
  });
  // Direct manipulation: one-finger pan; two-finger pinch zoom + full 360-degree rotation.
  const adjustStage=document.querySelector('.photo-adjust-preview');
  let cropPointers=new Map(),gestureStart=null;
  const pointDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const pointAngle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
  if(adjustStage){
    adjustStage.style.touchAction='none';
    adjustStage.addEventListener('contextmenu',e=>e.preventDefault());
    adjustStage.addEventListener('pointerdown',e=>{
      e.preventDefault(); adjustStage.setPointerCapture(e.pointerId);
      cropPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(cropPointers.size===1) gestureStart={mode:'pan',x:e.clientX,y:e.clientY,px:photoTransform.x,py:photoTransform.y};
      if(cropPointers.size===2){
        const pts=[...cropPointers.values()];
        gestureStart={mode:'pinch',distance:pointDistance(pts[0],pts[1]),angle:pointAngle(pts[0],pts[1]),zoom:photoTransform.zoom,rotation:photoTransform.rotation||0};
      }
    });
    adjustStage.addEventListener('pointermove',e=>{
      if(!cropPointers.has(e.pointerId))return;
      cropPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const pts=[...cropPointers.values()];
      if(pts.length>=2 && gestureStart && gestureStart.mode==='pinch'){
        const dist=pointDistance(pts[0],pts[1]);
        const angle=pointAngle(pts[0],pts[1]);
        photoTransform.zoom=Math.max(1,Math.min(4,gestureStart.zoom*(dist/Math.max(1,gestureStart.distance))));
        let delta=angle-gestureStart.angle;
        if(delta>180)delta-=360; if(delta<-180)delta+=360;
        photoTransform.rotation=((gestureStart.rotation+delta)%360+360)%360;
      } else if(pts.length===1 && gestureStart && gestureStart.mode==='pan'){
        const rect=adjustStage.getBoundingClientRect();
        photoTransform.x=Math.max(0,Math.min(100,gestureStart.px+(e.clientX-gestureStart.x)/rect.width*100));
        photoTransform.y=Math.max(0,Math.min(100,gestureStart.py+(e.clientY-gestureStart.y)/rect.height*100));
      }
      paintPhotoPreview();
    });
    const stop=e=>{
      cropPointers.delete(e.pointerId);
      if(cropPointers.size===1){const p=[...cropPointers.values()][0];gestureStart={mode:'pan',x:p.x,y:p.y,px:photoTransform.x,py:photoTransform.y};}
      else if(cropPointers.size===0)gestureStart=null;
      else if(cropPointers.size===2){const pts=[...cropPointers.values()];gestureStart={mode:'pinch',distance:pointDistance(pts[0],pts[1]),angle:pointAngle(pts[0],pts[1]),zoom:photoTransform.zoom,rotation:photoTransform.rotation||0};}
    };
    ['pointerup','pointercancel','lostpointercapture'].forEach(t=>adjustStage.addEventListener(t,stop));
  }
  const photoZoomControl=document.getElementById('photoZoom');
  const photoRotationControl=document.getElementById('photoRotation');
  const resetPhotoAdjust=document.getElementById('resetPhotoAdjust');
  if(photoZoomControl)photoZoomControl.addEventListener('input',()=>{photoTransform.zoom=Number(photoZoomControl.value)||1;paintPhotoPreview();});
  if(photoRotationControl)photoRotationControl.addEventListener('input',()=>{photoTransform.rotation=Number(photoRotationControl.value)||0;paintPhotoPreview();});
  if(resetPhotoAdjust)resetPhotoAdjust.addEventListener('click',()=>{photoTransform={zoom:1,x:50,y:50,rotation:0};paintPhotoPreview();});
  const closePhotoAdjust=document.getElementById('closePhotoAdjust');if(closePhotoAdjust)closePhotoAdjust.addEventListener('click',()=>{photoAdjustOverlay.hidden=true;document.body.classList.remove('photo-adjust-open');pendingPhotoData='';});
  if(photoAdjustOverlay)photoAdjustOverlay.addEventListener('click',e=>{if(e.target===photoAdjustOverlay){photoAdjustOverlay.hidden=true;document.body.classList.remove('photo-adjust-open');pendingPhotoData='';}});
  const savePhotoAdjust=document.getElementById('savePhotoAdjust');if(savePhotoAdjust)savePhotoAdjust.addEventListener('click',async(e)=>{e.preventDefault();e.stopPropagation();if(!pendingPhotoData)return;savePhotoAdjust.disabled=true;const oldLabel=savePhotoAdjust.textContent;savePhotoAdjust.textContent='Saving…';const saved=await applyFounderPhoto(pendingPhotoData,photoTransform);savePhotoAdjust.disabled=false;savePhotoAdjust.textContent=oldLabel;if(saved){pendingPhotoData='';if(photoAdjustOverlay){photoAdjustOverlay.hidden=true;document.body.classList.remove('photo-adjust-open');}}});
  const founderPhoto=document.getElementById('founderPhoto'),photoLightbox=document.getElementById('founderPhotoLightbox'),photoLarge=document.getElementById('founderPhotoLarge');let photoHoldTimer=null,photoHoldFired=false;
  if(founderPhoto&&photoLightbox){
    founderPhoto.addEventListener('contextmenu',e=>e.preventDefault());
    founderPhoto.addEventListener('dragstart',e=>e.preventDefault());
    founderPhoto.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;photoHoldFired=false;clearTimeout(photoHoldTimer);photoHoldTimer=setTimeout(()=>{const image=founderPhoto.querySelector('img');if(!image)return;photoHoldFired=true;photoLarge.src=image.src;photoLarge.style.objectPosition=image.style.objectPosition||'50% 50%';photoLarge.style.transform='none';photoLightbox.hidden=false;},2000);});
    ['pointerup','pointerleave','pointercancel'].forEach(t=>founderPhoto.addEventListener(t,()=>clearTimeout(photoHoldTimer)));
    photoLightbox.addEventListener('click',()=>{photoLightbox.hidden=true;});photoLightbox.addEventListener('contextmenu',e=>e.preventDefault());
  }
  const founderDatesOverlay=document.getElementById('founderDatesOverlay');
  let founderDates={birthday:'',birthdayAlerts:false,specialDays:[]};
  function accountSettingsKey(kind) {
    const id = window.__abaroxCurrentUserId || 'guest';
    return `abarox:${kind}:${id}`;
  }
  function loadAccountSettings() {
    try {
      const datesKey = accountSettingsKey('dates');
      const privacyKey = accountSettingsKey('privacy');
      let savedDates = localStorage.getItem(datesKey);
      let savedPrivacy = localStorage.getItem(privacyKey);

      // One-time recovery: the previous update wrote Founder-only values to global keys.
      // Migrate those values only into the authenticated Founder account, never other users.
      if (window.__abaroxCurrentUserId === FOUNDER_AUTH_ID) {
        if (!savedDates) {
          const legacyDates = localStorage.getItem('yunexFounderDates');
          if (legacyDates) { savedDates = legacyDates; localStorage.setItem(datesKey, legacyDates); }
        }
        if (!savedPrivacy) {
          const legacyPrivacy = localStorage.getItem('yunexAccountPrivacy');
          if (legacyPrivacy) { savedPrivacy = legacyPrivacy; localStorage.setItem(privacyKey, legacyPrivacy); }
        }
      }
      founderDates = {birthday:'',birthdayAlerts:false,specialDays:[],...(savedDates ? JSON.parse(savedDates) : {})};
    } catch (_) {
      founderDates={birthday:'',birthdayAlerts:false,specialDays:[]};
    }
  }
  loadAccountSettings();

  function renderSpecialDays() {
    const list=document.getElementById('specialDaysList');
    if(!list)return;
    list.innerHTML='';
    founderDates.specialDays.forEach((d,i)=>{
      const row=document.createElement('div');
      row.className='special-day-item';
      const info=document.createElement('span');
      info.textContent=`${d.title} · ${d.date} · ${d.time}`;
      const rm=document.createElement('button');
      rm.type='button'; rm.textContent='Remove';
      rm.addEventListener('click',()=>{
        founderDates.specialDays.splice(i,1);
        renderSpecialDays();
      });
      row.append(info,rm); list.appendChild(row);
    });
  }
  function showSettingsPage(page) {
    document.querySelectorAll('#founderDatesOverlay [data-settings-page]').forEach(section => {
      section.hidden = section.dataset.settingsPage !== page;
    });
    const title = document.getElementById('founderDatesTitle');
    const pageTitles = { main:'Profile Settings', password:'Password', birthday:'Birthday', privacy:'Privacy', special:'My Special Days', theme:'Theme', logout:'Log out' };
    if (title) title.textContent = pageTitles[page] || 'Profile Settings';
  }
  // Delegated Settings navigation: resilient to mobile tap targets and page-cache updates.
  if (founderDatesOverlay) founderDatesOverlay.addEventListener('click', event => {
    const openButton = event.target.closest('[data-settings-open]');
    if (openButton) {
      event.preventDefault();
      showSettingsPage(openButton.dataset.settingsOpen);
      return;
    }
    const backButton = event.target.closest('[data-settings-back]');
    if (backButton) {
      event.preventDefault();
      showSettingsPage('main');
    }
  });
  function openFounderDates() {
    const birthday=document.getElementById('founderBirthday');
    const alerts=document.getElementById('founderBirthdayAlerts');
    const privateToggle=document.getElementById('privateAccountToggle');
    const tagToggle=document.getElementById('manualTagApproval');
    if(birthday)birthday.value=founderDates.birthday||'';
    if(alerts)alerts.checked=!!founderDates.birthdayAlerts;
    let privacy={};
    try { privacy=JSON.parse(localStorage.getItem(accountSettingsKey('privacy'))||'{}'); } catch (_) {}
    if(privateToggle)privateToggle.checked=currentProfileAuthUser ? currentAccountIsPrivate : !!privacy.isPrivate;
    if(tagToggle)tagToggle.checked=privacy.manualTagApproval!==false;
    renderSpecialDays();
    if(founderDatesOverlay){showSettingsPage('main');founderDatesOverlay.hidden=false;}
  }
  if(founderSettingsButton)founderSettingsButton.addEventListener('click',openFounderDates);

  // Account contact fields are a prototype-only convenience. Never persist passwords here.
  const founderAccountMobile=document.getElementById('founderAccountMobile');
  const founderAccountEmail=document.getElementById('founderAccountEmail');
  try {
    const savedContact=JSON.parse(localStorage.getItem('yunexFounderContactPreview')||'null');
    if(savedContact&&founderAccountMobile&&/^\d{10}$/.test(savedContact.mobile||''))founderAccountMobile.value=savedContact.mobile;
    if(savedContact&&founderAccountEmail&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(savedContact.email||''))founderAccountEmail.value=savedContact.email;
  } catch (_) {}
  const saveFounderContact=document.getElementById('saveFounderContact');
  if(saveFounderContact)saveFounderContact.addEventListener('click',()=>{
    const mobile=(founderAccountMobile?.value||'').trim();
    const email=(founderAccountEmail?.value||'').trim();
    if(!/^\d{10}$/.test(mobile)){alert('Mobile number exactly 10 digits ka hona chahiye.');return;}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){alert('Valid email address enter karein.');return;}
    try{localStorage.setItem('yunexFounderContactPreview',JSON.stringify({mobile,email}));}
    catch(_){alert('Is browser mein preview details save nahi ho paayi.');return;}
    // Successful saves stay silent; no confirmation popup.
  });

  const closeFounderDates=document.getElementById('closeFounderDates');
  if(closeFounderDates)closeFounderDates.addEventListener('click',()=>founderDatesOverlay.hidden=true);
  if(founderDatesOverlay)founderDatesOverlay.addEventListener('click',e=>{
    if(e.target===founderDatesOverlay)founderDatesOverlay.hidden=true;
  });
  const addSpecialDay=document.getElementById('addSpecialDay');
  if(addSpecialDay)addSpecialDay.addEventListener('click',()=>{
    const title=document.getElementById('specialDayTitle').value.trim();
    const date=document.getElementById('specialDayDate').value;
    const time=document.getElementById('specialDayTime').value||'09:00';
    if(!title||!date){alert('Special day name aur date dono bharo.');return;}
    founderDates.specialDays.push({title,date,time});
    document.getElementById('specialDayTitle').value='';
    document.getElementById('specialDayDate').value='';
    renderSpecialDays();
  });
  async function saveFounderSettings() {
    founderDates.birthday=document.getElementById('founderBirthday').value;
    founderDates.birthdayAlerts=document.getElementById('founderBirthdayAlerts').checked;
    const privacy={
      isPrivate:document.getElementById('privateAccountToggle').checked,
      manualTagApproval:document.getElementById('manualTagApproval').checked
    };
    try {
      if (!yunexSupabase) throw new Error('Supabase connection available nahi hai.');
      const { data: sessionData, error: sessionError } = await yunexSupabase.auth.getSession();
      if (sessionError) throw sessionError;
      const user = sessionData?.session?.user;
      if (!user) throw new Error('Privacy setting save karne ke liye login karein.');
      const { error } = await yunexSupabase.from('profiles')
        .update({ is_private: privacy.isPrivate }).eq('id', user.id);
      if (error) throw error;
      currentAccountIsPrivate = privacy.isPrivate;
      localStorage.setItem(accountSettingsKey('dates'),JSON.stringify(founderDates));
      localStorage.setItem(accountSettingsKey('privacy'),JSON.stringify(privacy));
    } catch (error) {
      alert('Settings save nahi hui: ' + error.message);
      return;
    }
    showSettingsPage('main');
  }
  document.querySelectorAll('#founderDatesOverlay .settings-save').forEach(button => button.addEventListener('click', saveFounderSettings));
  // Cover/banner feature intentionally removed from the Founder profile.
  try { localStorage.removeItem('yunexFounderCoverPhoto'); } catch (_) {}

  document.querySelectorAll('[data-profile-tab]').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('[data-profile-tab]').forEach(item => item.classList.toggle('selected', item === tab));
    const labels = { posts: ['No posts yet', 'Your photos and videos will appear here.'], reels: ['No reels yet', 'Your published videos will appear here.'], tagged: ['No tagged posts', 'Posts you are tagged in will appear here.'] };
    const copy = labels[tab.dataset.profileTab];
    document.getElementById('founderEmptyTitle').textContent = copy[0];
    document.getElementById('founderEmptyText').textContent = copy[1];
  }));

  const collabMessage = 'Brand Collaboration preview: creators aur brands campaign details, deliverables, promotion fee aur timeline share kar sakenge. Requests aur verified-brand checks Admin/backend se connect honge.';
  ['brandCollabFounder','brandCollabDemo'].forEach(id=>{const btn=document.getElementById(id);if(btn)btn.addEventListener('click',()=>alert(collabMessage));});
  document.querySelectorAll('[data-demo-profile-tab]').forEach(tab=>tab.addEventListener('click',()=>{
    document.querySelectorAll('[data-demo-profile-tab]').forEach(item=>item.classList.toggle('selected',item===tab));
    const copy={posts:['Posts','Creator photos and posts will appear here.'],reels:['Reels','Published short videos will appear here.'],tagged:['Tagged','Posts this creator is tagged in will appear here.']}[tab.dataset.demoProfileTab];
    document.getElementById('demoEmptyTitle').textContent=copy[0];document.getElementById('demoEmptyText').textContent=copy[1];
  }));

  const backFromDemoProfile = document.getElementById('backFromDemoProfile');
  if (backFromDemoProfile) backFromDemoProfile.remove();

  const shareFounderButton = document.getElementById('shareFounderProfile');
  if (shareFounderButton) shareFounderButton.addEventListener('click', async () => {
    const shareText = `${founderProfile.name} ${founderProfile.handle} · ABAROX Founder`;
    try {
      if (navigator.share) await navigator.share({ title: 'ABAROX Founder', text: shareText, url: location.href.split('#')[0] + '#profile' });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(shareText + ' · ' + location.href.split('#')[0] + '#profile'); shareFounderButton.textContent = 'Copied!'; }
      else shareFounderButton.textContent = 'Share unavailable';
    } catch (_) {}
  });

  updateChatLockMenu();
  const chatForm = document.getElementById('chatForm');
  const chatMessages = document.getElementById('chatMessages');
  const chatInput = document.getElementById('chatInput');
  const presenceStatus = document.getElementById('chatPresenceStatus');
  const presenceText = document.getElementById('chatPresenceText');
  const chatGalleryInput=document.getElementById('chatGalleryInput');const chatCameraInput=document.getElementById('chatCameraInput');
  function handleChatMediaInput(input){const file=input.files&&input.files[0];if(!file||!chatMessages)return;const bubble=document.createElement('div');bubble.className='chat-bubble sent attachment-bubble';if(file.type.startsWith('image/')){const img=document.createElement('img');img.alt=file.name||'Photo attachment';img.src=URL.createObjectURL(file);bubble.appendChild(img);}else if(file.type.startsWith('video/')){const video=document.createElement('video');video.controls=true;video.src=URL.createObjectURL(file);bubble.appendChild(video);}else bubble.textContent=file.name;addMessageMetaSafe(bubble);chatMessages.appendChild(bubble);chatMessages.scrollTop=chatMessages.scrollHeight;input.value='';if(chatInput)chatInput.focus({preventScroll:true});}
  if(chatGalleryInput)chatGalleryInput.addEventListener('change',()=>handleChatMediaInput(chatGalleryInput));if(chatCameraInput)chatCameraInput.addEventListener('change',()=>handleChatMediaInput(chatCameraInput));

  function setChatPresence(isTyping) {
    if (!presenceStatus || !presenceText) return;
    presenceText.textContent = isTyping ? 'Typing…' : 'Online';
    presenceStatus.classList.toggle('is-typing', !!isTyping);
    presenceStatus.setAttribute('aria-label', isTyping ? 'Typing' : 'Online');
  }


  function addMessageMetaSafe(bubble) {
    const meta = document.createElement('div'); meta.className = 'message-meta sent-meta';
    const time = document.createElement('time'); time.textContent = messageTime(); meta.appendChild(time);
    const status = document.createElement('span'); status.className = 'message-status'; status.textContent = '· demo'; meta.appendChild(status);
    bubble.appendChild(meta);
  }

  function messageTime() {
    return new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).format(new Date());
  }

  function addMessageMeta(bubble, statusText, isSent) {
    const meta = document.createElement('div');
    meta.className = 'message-meta' + (isSent ? ' sent-meta' : '');
    const time = document.createElement('time');
    time.textContent = messageTime();
    meta.appendChild(time);
    if (statusText) {
      const status = document.createElement('span');
      status.className = 'message-status';
      status.textContent = statusText;
      meta.appendChild(status);
    }
    bubble.appendChild(meta);
  }

  if (chatMessages && !chatMessages.querySelector('.chat-bubble.received .message-meta')) {
    const welcome = chatMessages.querySelector('.chat-bubble.received');
    if (welcome) addMessageMeta(welcome, '', false);
  }

  const chatSendButton = chatForm ? chatForm.querySelector('button[type="submit"]') : null;
  // Keep the mobile keyboard open when the Send control is tapped. Preventing
  // the button from taking focus avoids the input blur that hides Android's keyboard.
  if (chatSendButton) {
    chatSendButton.addEventListener('pointerdown', event => event.preventDefault());
    chatSendButton.addEventListener('mousedown', event => event.preventDefault());
  }

  // ABAROX single Kiss GIF animation system (independent from old CSS/SVG effects).
  const kissGifCooldownMs = 3000;
  let kissGifLastPlayed = 0;
  let kissGifLayer = null;
  function getKissGifChatZone() {
    const messages = document.getElementById('chatMessages');
    if (!messages) return null;
    const rect = messages.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }
  function playKissGif() {
    const now = Date.now();
    if (now - kissGifLastPlayed < kissGifCooldownMs) return false;
    const zone = getKissGifChatZone();
    if (!zone) return false;
    kissGifLastPlayed = now;
    if (kissGifLayer) kissGifLayer.remove();
    const layer = document.createElement('div');
    layer.className = 'abx-kiss-gif-layer';
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, {
      left: `${zone.left}px`, top: `${zone.top}px`, width: `${zone.width}px`, height: `${zone.height}px`
    });
    const img = document.createElement('img');
    img.className = 'abx-kiss-gif-image';
    img.alt = '';
    img.draggable = false;
    img.src = new URL('./assets/reactions/kiss.gif', document.baseURI).href;
    img.onerror = () => { layer.remove(); if (kissGifLayer === layer) kissGifLayer = null; console.error('[ABAROX Kiss GIF] Failed to load:', img.src); };
    img.onload = () => { layer.classList.add('is-visible'); };
    layer.appendChild(img);
    document.body.appendChild(layer);
    kissGifLayer = layer;
    // GIF has a finite playback; remove overlay after 3 seconds (slowed asset).
    window.setTimeout(() => { layer.classList.add('is-fading'); }, 2600);
    window.setTimeout(() => { layer.remove(); if (kissGifLayer === layer) kissGifLayer = null; }, 3100);
    return true;
  }
  function isKissTrigger(text) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    const emojiOnly = raw.replace(/[\uFE0F\u200D\s]/g, '');
    if (emojiOnly === '😘' || emojiOnly === '😚' || emojiOnly === '😙' || emojiOnly === '😗' || emojiOnly === '💋') return true;
    const normalized = raw.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (/\b(no|not|dont|don't|do not|never|stop|mat|nahi|nahin|na)\b.{0,24}\b(kiss|kissing|muah|chumma|chum(m)?a|chum(m)?ma|pappi|papa)\b/i.test(normalized)) return false;
    return /\b(kiss|kissing|kiss me|muah|mwah|chumma|chum(m)?a|chum(m)?ma|pappi)\b/i.test(normalized) || /चुम्मा|चुम्मी|पप्पी/.test(raw);
  }

  // ABAROX one-shot Love GIF: follows the exact same chat-zone, fade, opacity and timing rules as Kiss.
  const loveGifCooldownMs = 3000;
  let loveGifLastPlayed = 0;
  let loveGifLayer = null;
  function playLoveGif() {
    const now = Date.now();
    if (now - loveGifLastPlayed < loveGifCooldownMs) return false;
    const zone = getKissGifChatZone();
    if (!zone) return false;
    loveGifLastPlayed = now;
    if (loveGifLayer) loveGifLayer.remove();
    const layer = document.createElement('div');
    layer.className = 'abx-kiss-gif-layer';
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, {
      left: `${zone.left}px`, top: `${zone.top}px`, width: `${zone.width}px`, height: `${zone.height}px`
    });
    const img = document.createElement('img');
    img.className = 'abx-kiss-gif-image';
    img.alt = '';
    img.draggable = false;
    img.src = new URL('./assets/reactions/love.gif', document.baseURI).href;
    img.onerror = () => { layer.remove(); if (loveGifLayer === layer) loveGifLayer = null; console.error('[ABAROX Love GIF] Failed to load:', img.src); };
    img.onload = () => { layer.classList.add('is-visible'); };
    layer.appendChild(img);
    document.body.appendChild(layer);
    loveGifLayer = layer;
    window.setTimeout(() => { layer.classList.add('is-fading'); }, 2600);
    window.setTimeout(() => { layer.remove(); if (loveGifLayer === layer) loveGifLayer = null; }, 3100);
    return true;
  }
  function isLoveTrigger(text) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    // Heart emojis trigger the Love GIF even when included with a short message.
    if (/[❤♥💕💗💖💓💘💝💞💟]/u.test(raw)) return true;
    const normalized = raw.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    // Negated phrases should not trigger a romantic animation.
    if (/\b(dont|do not|never|not|nahi|nahin|mat)\b.{0,35}\b(love|pyar|pyaar|prem)\b/i.test(normalized)) return false;
    return /\b(i love you|love you|love u|luv you|luv u|ily|i luv you)\b/i.test(normalized)
      || /\b(tere se|tujh se|tujhse|tum se|tumse|aapse|apse)\b.{0,30}\b(pyar|pyaar|prem)\b.{0,20}\b(karta|karti|karata|kartee)\b.{0,12}\b(hu|hoon|hun)\b/i.test(normalized)
      || /\b(pyar|pyaar|prem)\b.{0,20}\b(karta|karti|karata|kartee)\b.{0,12}\b(hu|hoon|hun)\b/i.test(normalized)
      || /मैं.{0,20}(तुमसे|तुझसे|तेरे से|आपसे).{0,20}(प्यार|प्रेम).{0,15}(करता|करती).{0,10}(हूँ|हु)/u.test(raw);
  }
  function repositionLoveGifLayer() {
    if (!loveGifLayer) return;
    const zone = getKissGifChatZone(); if (!zone) return;
    Object.assign(loveGifLayer.style, {left:`${zone.left}px`,top:`${zone.top}px`,width:`${zone.width}px`,height:`${zone.height}px`});
  }
  window.addEventListener('resize', repositionLoveGifLayer, {passive:true});
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', repositionLoveGifLayer, {passive:true});
    window.visualViewport.addEventListener('scroll', repositionLoveGifLayer, {passive:true});
  }
  function repositionKissGifLayer() {
    if (!kissGifLayer) return;
    const zone = getKissGifChatZone(); if (!zone) return;
    Object.assign(kissGifLayer.style, {left:`${zone.left}px`,top:`${zone.top}px`,width:`${zone.width}px`,height:`${zone.height}px`});
  }
  window.addEventListener('resize', repositionKissGifLayer, {passive:true});
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', repositionKissGifLayer, {passive:true});
    window.visualViewport.addEventListener('scroll', repositionKissGifLayer, {passive:true});
  }

  if (chatForm) chatForm.addEventListener('submit', async event => {
    event.preventDefault();
    const value = chatInput?.value.trim();
    if (!value) return;
    if (!yunexSupabase || !activeChatConversationId || !currentProfileAuthUser?.id) {
      alert('Real chat session ready nahi hai. Explore se kisi real ABAROX profile ka Message button dabayein.');
      return;
    }
    const sendButton=chatSendButton;if(sendButton)sendButton.disabled=true;
    try {
      const {data,error}=await yunexSupabase.from('chat_messages')
        .insert({conversation_id:activeChatConversationId,sender_id:currentProfileAuthUser.id,body:value})
        .select('id,sender_id,body,created_at,deleted_at,delivered_at,read_at').single();
      if(error)throw error;
      renderSupabaseMessage(data,currentProfileAuthUser.id);
      rememberMilestoneMessage(data);refreshChatMilestones();
      if (isKissTrigger(value)) requestAnimationFrame(playKissGif);
      else if (isLoveTrigger(value)) requestAnimationFrame(playLoveGif);
      chatInput.value='';chatInput.focus({preventScroll:true});
    } catch(error) {
      console.warn('Message send failed:',error.message);
      alert('Message send nahi hua: '+error.message);
    } finally {
      if(sendButton)sendButton.disabled=false;
    }
  });


  // Local-only previews for the two approved chat games. Cross-device turns and
  // invitation delivery require the Supabase Realtime game-session backend.
  let selectedGame = 'ttt';
  let boardState = Array(9).fill('');
  let gameTurn = 'X';
  let wordItems = ['ABAROX'];
  function selectGame(which) {
    selectedGame = which;
    document.querySelectorAll('.game-choice').forEach(b => b.classList.toggle('active', b.dataset.game === which));
    document.getElementById('ticTacToeBoard').hidden = which !== 'ttt';
    document.getElementById('wordGamePanel').hidden = which !== 'word';
    document.getElementById('gameStatus').textContent = which === 'ttt' ? 'Tic-Tac-Toe · local preview' : 'Word Game · local preview';
  }
  function resetGames() {
    boardState = Array(9).fill(''); gameTurn = 'X';
    document.querySelectorAll('[data-cell]').forEach(b => b.textContent = '');
    wordItems = ['ABAROX']; document.getElementById('wordChain').textContent = wordItems.join(' · ');
    document.getElementById('gameStatus').textContent = 'Game reset · local preview';
  }
  function playCell(index) {
    if (boardState[index]) return;
    boardState[index] = gameTurn;
    const button = document.querySelector('[data-cell="' + index + '"]');
    if (button) button.textContent = gameTurn;
    const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    const won = wins.some(line => line.every(i => boardState[i] === gameTurn));
    if (won) document.getElementById('gameStatus').textContent = gameTurn + ' wins · local preview';
    else if (boardState.every(Boolean)) document.getElementById('gameStatus').textContent = 'Draw · local preview';
    else { gameTurn = gameTurn === 'X' ? 'O' : 'X'; document.getElementById('gameStatus').textContent = 'Turn: ' + gameTurn + ' · local preview'; }
  }
  const wordForm = document.getElementById('wordForm');
  if (wordForm) wordForm.addEventListener('submit', e => {
    e.preventDefault(); const input = document.getElementById('wordInput'); const word = input.value.trim();
    if (!word) return; wordItems.push(word); document.getElementById('wordChain').textContent = wordItems.join(' · '); input.value = '';
  });
  selectGame('ttt');

})();
