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
  let activeDemoUser = { name: 'Loading chat…', handle: '' };
  let activeChatMessagesForMilestones = [];
  let chatMilestoneTimer = null;
  const chatSessionGapMs = 15 * 60 * 1000;
  const chatNicknameStorageKey = 'abaroxPrivateChatNicknamesV1';
  const chatLockStorageKey='abaroxChatLocksPreview';const chatHistoryStorageKey='abaroxRecentChatsPreview';
  const chatClearStorageKey='abaroxChatClearForMeV1';
  function readChatClearMarkers(){try{return JSON.parse(localStorage.getItem(chatClearStorageKey)||'{}')}catch(_){return {}}}
  function chatClearMarkerKey(conversationId,viewerId){return conversationId&&viewerId?`${viewerId}:${conversationId}`:''}
  function getChatClearBefore(conversationId,viewerId){const key=chatClearMarkerKey(conversationId,viewerId);if(!key)return 0;const value=Number(readChatClearMarkers()[key]||0);return Number.isFinite(value)?value:0}
  function hiddenMessageKey(viewerId){return 'abarox:hidden-messages:'+viewerId;}
  function hiddenMessageIds(viewerId){try{return JSON.parse(localStorage.getItem(hiddenMessageKey(viewerId))||'[]')}catch(_){return []}}
  function isMessageAfterChatClear(message,conversationId,viewerId){const cutoff=getChatClearBefore(conversationId,viewerId);return !hiddenMessageIds(viewerId).includes(message?.id)&&(!cutoff||new Date(message?.created_at||0).getTime()>cutoff)}
  function saveChatClearMarker(conversationId,viewerId){const key=chatClearMarkerKey(conversationId,viewerId);if(!key)return false;const markers=readChatClearMarkers();markers[key]=Date.now();try{localStorage.setItem(chatClearStorageKey,JSON.stringify(markers));return true}catch(_){return false}}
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
  function setActiveChat(user){activeDemoUser={name:user.name||'ABAROX User',handle:user.handle||''};updateChatHeaderIdentity();const avatar=document.getElementById('chatAvatar');if(avatar){avatar.dataset.profileAvatar='user:'+activeDemoUser.handle;avatar.textContent=activeDemoUser.name[0].toUpperCase();}refreshAllProfileAvatars();saveRecentChat(activeDemoUser);updateChatLockMenu();}
  function updateChatLockMenu(){const button=document.getElementById('chatLockOption');if(button){const locked=!!readChatLocks()[chatUserKey(activeDemoUser)];button.textContent=locked?'🔓 Remove Chat Lock':'🔒 Chat Lock';}}
  let listRenderVersion=0;
  const chatListCache=new Map();
  async function renderChatList(query='',unlockedKey=null){
    const version=++listRenderVersion;
    const box=document.getElementById('chatListResults');if(!box)return;
    if(!query&&!unlockedKey)box.replaceChildren();
    if(!yunexSupabase){showChatListMessage('Messaging service is unavailable.');return;}
    const {data:sessionData,error:sessionError}=await yunexSupabase.auth.getSession();
    const viewer=sessionData?.session?.user;
    if(version!==listRenderVersion)return;
    if(sessionError||!viewer){box.replaceChildren();showChatListMessage('Login karke apni chats dekhein.');return;}
    const {data:conversations,error}=await yunexSupabase.from('chat_conversations').select('id,user_one,user_two,last_message_at').or(`user_one.eq.${viewer.id},user_two.eq.${viewer.id}`).order('last_message_at',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false});
    if(error){console.warn('Could not load conversations:',error.message);showChatListMessage('Chats load nahi hui: '+error.message);return;}
    const ids=[...new Set((conversations||[]).map(c=>c.user_one===viewer.id?c.user_two:c.user_one))];
    let profiles=[];
    if(ids.length){const result=await yunexSupabase.from('profiles').select('id,full_name,username,avatar_path').in('id',ids);if(result.error){console.warn('Could not load chat profiles:',result.error.message);}else profiles=result.data||[];}
    const conversationIds=(conversations||[]).map(c=>c.id);let latestByConversation=new Map();const unreadByConversation=new Map();
    if(conversationIds.length){const [recent,unreadResult]=await Promise.all([yunexSupabase.from('chat_messages').select('id,conversation_id,body,created_at,deleted_at').in('conversation_id',conversationIds).not('body','like','ABAROXFX:%').order('created_at',{ascending:false}).limit(Math.min(600,conversationIds.length*20)),yunexSupabase.from('chat_messages').select('conversation_id').in('conversation_id',conversationIds).neq('sender_id',viewer.id).not('body','like','ABAROXFX:%').is('read_at',null)]);if(!recent.error)(recent.data||[]).forEach(m=>{if(!isMessageAfterChatClear(m,m.conversation_id,viewer))return;if(!latestByConversation.has(m.conversation_id))latestByConversation.set(m.conversation_id,m);});if(!unreadResult.error)(unreadResult.data||[]).forEach(m=>unreadByConversation.set(m.conversation_id,(unreadByConversation.get(m.conversation_id)||0)+1));}
    if(version!==listRenderVersion)return;
    box.replaceChildren();
    const q=(query||'').trim().toLowerCase();const locks=readChatLocks();let count=0;let totalUnread=0;
    chatPinViewer=viewer.id;
    const pins=readChatPins();
    (conversations||[]).slice().sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))).forEach(conversation=>{
      const otherId=conversation.user_one===viewer.id?conversation.user_two:conversation.user_one;
      const profile=profiles.find(p=>p.id===otherId);if(!profile)return;
      const name=profile.full_name||profile.username||'ABAROX User';const handle='@'+(profile.username||'user');
      const lockKey=handle||name;const isLocked=!!locks[lockKey];if(isLocked&&unlockedKey!==lockKey)return;
      const unread=unreadByConversation.get(conversation.id)||0;totalUnread+=unread;
      if(q&&!isLocked&&!name.toLowerCase().includes(q)&&!handle.toLowerCase().includes(q))return;
      if(isLocked&&unlockedKey!==lockKey)return;
      const latest=latestByConversation.get(conversation.id);const preview=latest?(latest.body==='ABAROXHUG:request'?'🤗 Hug request':(latest.deleted_at?'This message was deleted':(latest.body||'Message')).slice(0,54)):'No messages yet';
      const row=makeChatListRow({name,handle,profileId:otherId,last:preview,avatarPath:profile.avatar_path,time:latest?.created_at,unread},!!isLocked);row.dataset.conversationId=conversation.id;if(pins.includes(conversation.id)){row.classList.add('is-pinned');row.querySelector('.chat-list-row-meta').append(Object.assign(document.createElement('span'),{className:'pin-label',textContent:'📌'}));}box.appendChild(row);count++;
    });
    const navBadge=document.getElementById('chatNavUnread');if(navBadge){navBadge.hidden=!totalUnread;navBadge.textContent=totalUnread>99?'99+':String(totalUnread);}
    refreshGlobalPresence();
    if(!q&&!unlockedKey)chatListCache.set(viewer.id,Array.from(box.children).map(n=>n.cloneNode(true)));
    if(!count)showChatListMessage(q?'No matching chats found.':'No chats yet. Explore a profile and tap Message to start.');
  }
  function showChatListMessage(message){const box=document.getElementById('chatListResults');if(!box)return;const empty=document.createElement('p');empty.className='chat-list-empty';empty.textContent=message;box.appendChild(empty);}
  function makeChatListRow(user,unlocked){const row=document.createElement('button');row.type='button';row.className='chat-list-row'+(unlocked?' unlocked':'');row.dataset.chatHandle=user.handle||'';row.dataset.chatName=user.name||'ABAROX User';row.dataset.profileId=user.profileId||'';row.innerHTML='<span class="chat-list-avatar"></span><span class="chat-list-copy"><span class="list-name-line"><b></b><span class="list-presence" aria-label="Offline"></span></span><small></small></span><span class="chat-list-row-meta"><time></time><i></i></span>';const avatar=row.querySelector('.chat-list-avatar');avatar.textContent=String(user.name||'A').split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();if(user.avatarPath){const url=/^https?:\/\//i.test(user.avatarPath)?user.avatarPath:yunexSupabase.storage.from('avatars').getPublicUrl(user.avatarPath).data?.publicUrl;if(url){const img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';avatar.replaceChildren(img);}}row.querySelector('b').textContent=user.name||'ABAROX User';row.querySelector('small').textContent=user.last||'Open conversation';const time=row.querySelector('time');if(user.time){const d=new Date(user.time);time.textContent=d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});}const badge=row.querySelector('i');badge.textContent=user.unread?String(user.unread):'';badge.hidden=!user.unread;row.querySelector('.chat-list-row-meta').append(Object.assign(document.createElement('span'),{textContent:unlocked?'🔓':''}));return row;}
  async function openSupabaseChat(user){
    activePresenceTargetUserId=null;
    const presenceStatus=document.getElementById('chatPresenceStatus');
    setChatOnlineState(false);
    if(presenceStatus)presenceStatus.hidden=true;
    activeDemoUser={name:'',handle:''};
    updateChatHeaderIdentity();
    const openingAvatar=document.getElementById('chatAvatar');
    if(openingAvatar){openingAvatar.replaceChildren();openingAvatar.textContent='';openingAvatar.removeAttribute('data-profile-avatar');openingAvatar.removeAttribute('data-remote-avatar');openingAvatar.removeAttribute('data-photo-loaded');openingAvatar.classList.remove('has-profile-photo');}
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

    hugStates.clear();activeChatProfileId=profile.id;activeChatConversationId=conversation.id;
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
    startTypingChannel(conversation.id,viewer.id);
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
  // Render deletion state from the server timestamp; undo is available only to the sender.
  function paintChatMessageBody(bubble,message,viewerId){
    const body=bubble.firstElementChild;if(!body)return;
    if(bubble._undoTimer){clearTimeout(bubble._undoTimer);bubble._undoTimer=null;}
    body.replaceChildren();
    if(!message.deleted_at){body.textContent=message.body||'';return;}
    body.textContent='This message was deleted';
    const deadline=Date.parse(message.deleted_at)+300000;
    if(message.sender_id!==viewerId||!Number.isFinite(deadline)||Date.now()>=deadline)return;
    const undo=document.createElement('button');undo.type='button';undo.className='chat-undo-delete';body.append(' ',undo);
    undo.textContent='Undo';bubble._undoTimer=setTimeout(()=>{undo.remove();bubble._undoTimer=null;},Math.max(0,deadline-Date.now()));
    undo.onclick=async e=>{e.stopPropagation();undo.disabled=true;try{
      const {data,error}=await yunexSupabase.rpc('abarox_undo_own_chat_message',{p_message:message.id});
      if(error)throw error;if(!data)throw new Error('Undo time expired');
      paintChatMessageBody(bubble,{...message,deleted_at:null},viewerId);chatListCache.delete(viewerId);
    }catch(err){undo.disabled=false;if(Date.now()>=deadline)undo.remove();else alert('Undo nahi hua: '+(err.message||err));}};
  }
  function renderSupabaseMessage(message,viewerId,triggerAnimation=false){
    const box=document.getElementById('chatMessages');if(!box||!message)return;
    if(handleHugMessage(message,viewerId,triggerAnimation))return;
    if(isSpecialFxBody(message.body)){if(triggerAnimation&&!message.deleted_at)showSpecialFx(message);return;}
    const existing=box.querySelector(`[data-message-id="${message.id}"]`);
    if(existing){updateMessageReceipt(existing,message);return;}
    const empty=box.querySelector('.chat-empty-state');if(empty)empty.remove();
    const bubble=document.createElement('div');const sent=message.sender_id===viewerId;bubble.className='chat-bubble '+(sent?'sent':'received');bubble.dataset.messageId=message.id;
    const body=document.createElement('div');bubble.appendChild(body);paintChatMessageBody(bubble,message,viewerId);
    const meta=document.createElement('div');meta.className='message-meta'+(sent?' sent-meta':'');const time=document.createElement('time');time.textContent=new Intl.DateTimeFormat([],{hour:'numeric',minute:'2-digit'}).format(new Date(message.created_at));meta.appendChild(time);bubble.appendChild(meta);
    if(sent) updateMessageReceipt(bubble,message);
    box.appendChild(bubble);box.scrollTop=box.scrollHeight;
    if(!message.deleted_at){const reactionKind=getWordTriggeredReaction(String(message.body||''));if(reactionKind && allowWordFx(reactionKind,message,!triggerAnimation))requestAnimationFrame(()=>playWordTriggeredGif(reactionKind));}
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
    const visibleData=(data||[]).filter(message=>isMessageAfterChatClear(message,conversationId,viewerId));
    if(!append){box.replaceChildren();activeChatMessagesForMilestones=visibleData.slice();}
    else visibleData.forEach(rememberMilestoneMessage);
    if(!visibleData.length&&!box.querySelector('.chat-bubble')){
      const empty=document.createElement('div');empty.className='chat-empty-state';empty.textContent='This chat is empty. Send your first message.';box.appendChild(empty);refreshChatMilestones();return;
    }
    visibleData.forEach(message=>renderSupabaseMessage(message,viewerId));
    refreshChatMilestones();
  }
  function subscribeToSupabaseMessages(conversationId,viewerId){
    if(activeChatRealtimeChannel){yunexSupabase.removeChannel(activeChatRealtimeChannel);activeChatRealtimeChannel=null;}
    return new Promise(resolve=>{
      let settled=false;const finish=value=>{if(!settled){settled=true;clearTimeout(timeout);resolve(value);}};
      const timeout=setTimeout(()=>{console.warn('Chat realtime subscription timed out; messages can still be refreshed.');finish(false);},6000);
      activeChatRealtimeChannel=yunexSupabase.channel('abarox-chat-'+conversationId)
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages',filter:'conversation_id=eq.'+conversationId},payload=>{
          if(!isMessageAfterChatClear(payload.new,conversationId,viewerId))return;
          const empty=document.querySelector('#chatMessages .chat-empty-state');if(empty)empty.remove();
          renderSupabaseMessage(payload.new,viewerId,true);
          rememberMilestoneMessage(payload.new);refreshChatMilestones();
          if(payload.new.sender_id!==viewerId && document.visibilityState==='visible'){
            markChatMessagesDelivered(conversationId);
            window.setTimeout(()=>markChatMessagesSeen(conversationId),700);
          }
        })
        .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chat_messages',filter:'conversation_id=eq.'+conversationId},payload=>{
          const bubble=document.querySelector('#chatMessages [data-message-id="'+payload.new.id+'"]');
          if(bubble){paintChatMessageBody(bubble,payload.new,viewerId);chatListCache.delete(viewerId);}
          if(bubble)updateMessageReceipt(bubble,payload.new);
        })
        .subscribe(status=>{
          if(status==='SUBSCRIBED')finish(true);
          else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){console.warn('Chat realtime subscription status:',status);finish(false);}
        });
    });
  }
  // Ephemeral, private conversation-scoped typing broadcasts.
  let typingChannel=null, typingConversation=null, typingReady=false, typingSendTimer=null, typingHideTimer=null, typingLastSent=0, typingWasActive=false;
  function hideRemoteTyping(){
    clearTimeout(typingHideTimer);document.getElementById('abRemoteTyping')?.remove();
  }
  function stopTypingChannel(){
    clearTimeout(typingSendTimer);hideRemoteTyping();typingReady=false;typingWasActive=false;typingLastSent=0;
    const ch=typingChannel;typingChannel=null;typingConversation=null;
    if(ch&&yunexSupabase)yunexSupabase.removeChannel(ch);
  }
  function sendTypingState(active){
    if(!typingChannel||!typingReady)return;
    typingWasActive=active;
    typingChannel.send({type:'broadcast',event:'typing',payload:{user_id:currentProfileAuthUser?.id,active}}).catch(()=>{});
  }
  function startTypingChannel(conversationId,viewerId){
    stopTypingChannel();if(!yunexSupabase||!conversationId||!viewerId)return;
    typingConversation=conversationId;
    const ch=yunexSupabase.channel('abarox-typing:'+conversationId,{config:{private:true,broadcast:{self:false}}});typingChannel=ch;
    ch.on('broadcast',{event:'typing'},({payload})=>{
      if(typingChannel!==ch||currentView!=='chat'||activeChatConversationId!==conversationId||payload?.user_id!==activePresenceTargetUserId)return;
      hideRemoteTyping();if(!payload.active)return;
      const box=document.getElementById('chatMessages');if(!box)return;
      const nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<90;
      const el=document.createElement('div');el.id='abRemoteTyping';el.className='ab-remote-typing';el.setAttribute('role','status');
      el.innerHTML='<span class="ab-typing-wave" aria-hidden="true"><i></i><i></i><i></i></span><span>Typing</span>';
      box.appendChild(el);if(nearBottom)box.scrollTop=box.scrollHeight;
      typingHideTimer=setTimeout(hideRemoteTyping,3500);
    }).subscribe(status=>{if(typingChannel===ch)typingReady=status==='SUBSCRIBED';});
  }
  function setChatOnlineState(isOnline){
    const status=document.getElementById('chatPresenceStatus');const text=document.getElementById('chatPresenceText');
    if(!status||!text)return;
    status.hidden=false;
    text.textContent=isOnline?'Online':'Offline';
    status.classList.toggle('is-offline',!isOnline);
    status.classList.remove('is-typing');
    status.setAttribute('aria-label',isOnline?'Online':'Offline');
  }
  function refreshGlobalPresence(){
    if(!activeChatPresenceChannel)return;
    const state=activeChatPresenceChannel.presenceState();
    const onlineIds=new Set(Object.values(state).flat().map(m=>m?.user_id).filter(Boolean));
    document.querySelectorAll('.chat-list-row[data-profile-id]').forEach(row=>{
      const dot=row.querySelector('.list-presence');if(!dot)return;
      const online=onlineIds.has(row.dataset.profileId);dot.classList.toggle('online',online);dot.title=online?'Online':'Offline';dot.setAttribute('aria-label',dot.title);
    });
    if(!activePresenceTargetUserId)return;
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
  async function stopGlobalPresenceForStudy(){
    if(activeChatPresenceChannel&&yunexSupabase){try{await yunexSupabase.removeChannel(activeChatPresenceChannel);}catch(error){console.warn('Could not pause presence for Study Hub:',error?.message||error);}}
    activeChatPresenceChannel=null;activePresenceUserId=null;activePresenceTargetUserId=null;
  }
  async function resumeGlobalPresenceAfterStudy(){
    const viewerId=currentProfileAuthUser?.id;
    if(viewerId&&yunexSupabase)await startGlobalPresence(viewerId);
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

  function closeChatListOverlay() {
    if(history.state?.abaroxChatList){const state={...history.state};delete state.abaroxChatList;history.replaceState(state,'',location.href);}
    ['chatListOverlay','studyHubOverlay'].forEach(id=>{const node=document.getElementById(id);if(node){node.hidden=true;node.style.display='';}});
    const overlay = document.getElementById('chatListOverlay');
    if (overlay) {
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('chat-list-open');
    document.querySelectorAll('main > .view').forEach(view=>{view.style.visibility='';view.style.pointerEvents='';});
    document.getElementById('openStudyHub')?.classList.remove('active');
    resumeGlobalPresenceAfterStudy();
  }

  function renderView(id) {
    if (id !== 'chat') closeChatListOverlay();
    if (!document.getElementById(id)) id = 'feed';
    if (id === 'adminPanel' && !window.__abaroxFounderAdminVerified) id = 'profile';
    if (id !== 'chat' && yunexSupabase) {
      if (activeChatRealtimeChannel) yunexSupabase.removeChannel(activeChatRealtimeChannel);
      activeChatRealtimeChannel = null;
      setChatOnlineState(false);
    }
    if(id!=='chat'){stopChatMilestoneClock();stopTypingChannel();}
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
    else {
      window.scrollTo(0, 0);
      const activeView = document.getElementById(id);
      if (activeView) activeView.scrollTop = 0;
    }
    if (id === 'explore' && typeof loadPhotoFeed === 'function') {
      const hashtagFeed = document.getElementById('hashtagExploreFeed');
      const showingHashtag = hashtagFeed && !hashtagFeed.hidden;
      if (!showingHashtag) {
        const publicFeed = document.getElementById('explorePublicFeed');
        if (publicFeed) publicFeed.hidden = false;
        loadPhotoFeed(null, 'explorePublicFeed');
      }
    }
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
    let previousViewportHeight=window.visualViewport.height;
    window.visualViewport.addEventListener('resize',()=>{const height=window.visualViewport.height;const grew=height>previousViewportHeight+30;previousViewportHeight=height;syncVisibleViewport();if(grew&&currentView==='chat')requestAnimationFrame(()=>{const box=document.getElementById('chatMessages');if(box)box.scrollTop=box.scrollHeight;});}, { passive: true });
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
    if(id==='upload') document.getElementById('abGalleryFiles')?.click();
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
    if(section==='content'){
      const [{data:musicReports,error:musicError},{data:commentReports,error:commentError},{data:postReports,error:postReportError}]=await Promise.all([
        db.from('abarox_music_reports').select('id,post_id,reporter_id,reason,details,status,created_at').order('created_at',{ascending:false}).limit(50),
        db.from('abarox_comment_reports').select('id,comment_id,reporter_id,reason,status,created_at').order('created_at',{ascending:false}).limit(50),
        db.from('abarox_post_reports').select('id,post_id,reporter_id,reported_user_id,reason,status,created_at').order('created_at',{ascending:false}).limit(50)
      ]);
      const postReportHtml=postReportError?`<div class="admin-warning">Post reports load nahi hue: ${adminEsc(postReportError.message)}</div>`:(postReports||[]).map(r=>`<article class="admin-record"><b>Post report · ${adminEsc(r.status)}</b><small>Report: ${adminEsc(r.id)}<br>Post ID: ${adminEsc(r.post_id)}<br>Reporter ID: ${adminEsc(r.reporter_id)}<br>Post Owner ID: ${adminEsc(r.reported_user_id)}<br>Reason: ${adminEsc(r.reason)}<br>${adminEsc(r.created_at)}</small></article>`).join('')||'<div class="admin-empty">No photo/video post reports.</div>';      const musicHtml=musicError?`<div class="admin-warning">Music reports load nahi hue: ${adminEsc(musicError.message)}</div>`:(musicReports||[]).map(r=>`<article class="admin-record"><b>Music report · ${adminEsc(r.status)}</b><small>Report: ${adminEsc(r.id)}<br>Post: ${adminEsc(r.post_id)}<br>Reporter: ${adminEsc(r.reporter_id)}<br>Reason: ${adminEsc(r.reason)}<br>Details: ${adminEsc(r.details||'Not provided')}<br>${adminEsc(r.created_at)}</small>${r.status==='pending'||r.status==='under_review'?`<div class="admin-record-actions"><button data-mute-music-report="${adminEsc(r.id)}" data-post-id="${adminEsc(r.post_id)}">Mute audio & mark valid</button><button data-dismiss-music-report="${adminEsc(r.id)}">Dismiss report</button></div>`:''}</article>`).join('')||'<div class="admin-empty">No music reports yet.</div>';
      const commentHtml=commentError?`<div class="admin-warning">Comment reports load nahi hue: ${adminEsc(commentError.message)}</div>`:(commentReports||[]).map(r=>`<article class="admin-record"><b>Comment report · ${adminEsc(r.status)}</b><small>Report: ${adminEsc(r.id)}<br>Comment: ${adminEsc(r.comment_id||'Already removed')}<br>Reporter: ${adminEsc(r.reporter_id)}<br>Reason: ${adminEsc(r.reason)}<br>${adminEsc(r.created_at)}</small>${r.status==='pending'||r.status==='under_review'?`<div class="admin-record-actions"><button data-remove-comment-report="${adminEsc(r.id)}" data-comment-id="${adminEsc(r.comment_id||'')}">Remove comment & resolve</button><button data-dismiss-comment-report="${adminEsc(r.id)}">Dismiss report</button></div>`:''}</article>`).join('')||'<div class="admin-empty">No comment reports yet.</div>';
      adminSet(`<h2>Content Management</h2><p class="muted">Photo posts, content reports and future Reels controls.</p><section class="planned-badge-module"><div><span class="planned-silver-star">✦</span><div><b>Special Badge</b><small>Planned · after verified photo-view tracking</small></div></div><p>Founder-configurable follower + view thresholds, profile eligibility requests, bulk awarding, individual revocation and audit history. Distinct from Founder and Celebrity badges.</p></section><h3>Photo / Video Post Reports</h3><div class="admin-record-list">${postReportHtml}</div><h3>Music copyright reports</h3><p class="tiny muted">Only mark a report valid after checking the rights evidence. Valid reports mute the post audio and add a strike; the third valid strike pauses music uploads for 30 days.</p><div class="admin-record-list">${musicHtml}</div><h3>Comment reports</h3><div class="admin-record-list">${commentHtml}</div>`);return;
    }
    const descriptions={content:'Photo posts, reported content and future Reels controls.',competitions:'Competition creation, participants, winners and rewards.',security:'Role assignments, admin activity logs, security events and audit history.',settings:'Maintenance mode, emergency feature controls and platform settings.'};
    const missing={content:'Content moderation actions are still pending their dedicated secure workflow.',competitions:'Competition, participant and reward tables are not yet present or confirmed.',security:'A dedicated admin audit-log and security-event backend is not yet present. Founder role verification is active.',settings:'Platform-wide settings and emergency feature flags are not yet stored in a secured backend.'};
    const badgePlan=section==='content'?'<section class="planned-badge-module"><div><span class="planned-silver-star">✦</span><div><b>Special Badge</b><small>Planned · activates after photo view tracking and eligibility backend</small></div></div><p>Founder-configurable follower + view thresholds, user eligibility requests, bulk awarding, individual revocation and audit history. Distinct from Founder and Celebrity badges.</p></section>':'';
    adminSet(`<h2>${({content:'Content Management',competitions:'Competition Management',security:'Admin & Security',settings:'Platform Settings'})[section]||'Admin'}</h2><p class="muted">${adminEsc(descriptions[section]||'')}</p>${badgePlan}<div class="admin-warning">${adminEsc(missing[section]||'This module is not available yet.') } No unsafe or pretend controls are shown.</div>`);
  }
  document.getElementById('openFounderAdmin')?.addEventListener('click',async()=>{if(!await verifyFounderAdmin()){alert('Founder access verify nahi hua.');return;}window.__abaroxFounderAdminVerified=true;navigate('adminPanel');adminShowLanding();});
  document.getElementById('refreshAdminPanel')?.addEventListener('click',()=>{const state=history.state;const section=state?.view==='adminPanel'&&state.adminSection?state.adminSection:null;if(section)adminLoad(section);else adminShowLanding();});
  document.getElementById('adminModuleGrid')?.addEventListener('click',e=>{const b=e.target.closest('[data-admin-section]');if(b)openAdminSection(b.dataset.adminSection,true);});
  adminWorkspace?.addEventListener('input',async e=>{if(e.target.id!=='adminUserSearch')return;const term=e.target.value.trim();const box=document.getElementById('adminUserResults');if(!box)return;if(term.length<2){box.innerHTML='<div class="admin-empty">Type at least 2 characters.</div>';return;}const {data,error}=await yunexSupabase.rpc('search_abarox_profiles',{p_term:term});if(error){box.innerHTML=`<div class="admin-warning">${adminEsc(error.message)}</div>`;return;}box.innerHTML=(data||[]).map(x=>`<article class="admin-record"><b>${adminEsc(x.full_name)}</b><small>@${adminEsc(x.username)} · ${adminEsc(x.abarox_id||'ID restricted')}<br>Profile: ${adminEsc(x.profile_id)}</small></article>`).join('')||'<div class="admin-empty">No matching profiles.</div>';});
  adminWorkspace?.addEventListener('click',async e=>{
    if(e.target.closest('[data-admin-retry-dashboard]')){adminLoad('dashboard');return;}
    const muteMusic=e.target.closest('[data-mute-music-report]');if(muteMusic){if(!await verifyFounderAdmin())return alert('Founder verification failed.');if(!confirm('Mark this copyright report valid and mute the post music?'))return;const reportId=muteMusic.dataset.muteMusicReport;const {error}=await yunexSupabase.rpc('abarox_review_music_report',{p_report_id:reportId,p_valid:true});if(error){alert('Music moderation failed: '+error.message);return;}alert('Audio muted and valid violation recorded. Third valid strike pauses music uploads for 30 days.');adminLoad('content');return;}
    const dismissMusic=e.target.closest('[data-dismiss-music-report]');if(dismissMusic){if(!await verifyFounderAdmin())return alert('Founder verification failed.');const {error}=await yunexSupabase.rpc('abarox_review_music_report',{p_report_id:dismissMusic.dataset.dismissMusicReport,p_valid:false});if(error)alert(error.message);else adminLoad('content');return;}
    const removeComment=e.target.closest('[data-remove-comment-report]');if(removeComment){if(!await verifyFounderAdmin())return alert('Founder verification failed.');if(!confirm('Remove this reported comment and its replies?'))return;const reportId=removeComment.dataset.removeCommentReport;const {error}=await yunexSupabase.rpc('abarox_review_comment_report',{p_report_id:reportId,p_remove:true});if(error)alert(error.message);else adminLoad('content');return;}
    const dismissComment=e.target.closest('[data-dismiss-comment-report]');if(dismissComment){if(!await verifyFounderAdmin())return alert('Founder verification failed.');const {error}=await yunexSupabase.rpc('abarox_review_comment_report',{p_report_id:dismissComment.dataset.dismissCommentReport,p_remove:false});if(error)alert(error.message);else adminLoad('content');return;}
    const save=e.target.closest('[data-save-report]');if(save){const id=save.dataset.saveReport;const status=adminWorkspace.querySelector(`[data-report-status="${CSS.escape(id)}"]`)?.value;if(!await verifyFounderAdmin())return alert('Founder verification failed.');const {error}=await yunexSupabase.from('abarox_safety_reports').update({status,reviewed_by:FOUNDER_AUTH_ID,reviewed_at:new Date().toISOString()}).eq('id',id);if(error)alert('Status update failed: '+error.message);else alert('Report status updated.');return;}
    const evidence=e.target.closest('[data-show-evidence]');if(evidence){const id=evidence.dataset.showEvidence;const box=document.getElementById('evidence-'+id);const {data,error}=await yunexSupabase.from('abarox_safety_report_evidence').select('id,original_message_id,sender_id,message_body,message_created_at,captured_at').eq('report_id',id).order('captured_at',{ascending:true});if(box)box.innerHTML=error?`<div class="admin-warning">${adminEsc(error.message)}</div>`:(data||[]).map(x=>`<div class="admin-record"><small>Sender: ${adminEsc(x.sender_id)} · ${adminEsc(x.message_created_at)}</small><p>${adminEsc(x.message_body)}</p></div>`).join('')||'<div class="admin-empty">No message evidence attached.</div>';return;}
    const mark=e.target.closest('[data-mark-admin-read]');if(mark){const {error}=await yunexSupabase.from('abarox_admin_notifications').update({is_read:true}).eq('id',mark.dataset.markAdminRead);if(error)alert(error.message);else openAdminSection('notifications',true);return;}
    const openReport=e.target.closest('[data-open-admin-report]');if(openReport){openAdminSection('safety',true);}
  });

  // All internal navigation uses one delegated handler, including dynamically shown controls.
  const studyMenuMessages={classes:'Your classes will be loaded from the Study Hub database.',students:'Only this teacher’s own class roster will be visible after server-side authorization is connected.',assignments:'Assignments will be connected to the class database.',materials:'Study materials will be connected to secure class storage.',submissions:'Student submissions will be visible only to the assigned teacher.',tests:'Tests and MCQ quizzes will be connected in the Study Hub backend.',attendance:'Attendance records will be private to the assigned class.',leave:'Leave applications will be visible only to the student and assigned teacher.',announcements:'Class announcements will be delivered through Study Hub notifications.',progress:'Progress reports will be calculated from verified class records.',discussion:'Class discussion will be limited to joined class members.',settings:'Class links and permissions will be secured by Supabase policies.',joined:'Your joined classes will appear here.',homework:'Your assignments and due dates will appear here.',results:'Your marks and teacher feedback will appear here.'};
  let studyProfileCache = null;
  let studyProfileAccountId = null;
  function readStudyRole(){return studyProfileCache?.role||'';}
  function readStudyProfile(){return studyProfileCache;}
  async function loadStudyProfileForAccount(){
    const {data:authData,error:authError}=await yunexSupabase.auth.getUser();
    const user=authData?.user;
    if(authError||!user){studyProfileCache=null;studyProfileAccountId=null;return {user:null,error:authError||new Error('Please login to use Study Hub.')};}
    studyProfileAccountId=user.id;
    const {data,error}=await yunexSupabase.from('abarox_study_profiles').select('user_id,role,full_name,school_name,class_name,created_at').eq('user_id',user.id).maybeSingle();
    if(error){studyProfileCache=null;return {user,error};}
    studyProfileCache=data?{role:data.role,name:data.full_name,school:data.school_name||'',className:data.class_name||'',createdAt:data.created_at}:null;
    return {user,error:null};
  }
  async function saveStudyProfileForAccount(profile){
    const {data:authData,error:authError}=await yunexSupabase.auth.getUser();const user=authData?.user;
    if(authError||!user)throw (authError||new Error('Please login again.'));
    const payload={user_id:user.id,role:profile.role,full_name:profile.name,school_name:profile.school||null,class_name:profile.className||null};
    const {data,error}=await yunexSupabase.from('abarox_study_profiles').upsert(payload,{onConflict:'user_id'}).select('user_id,role,full_name,school_name,class_name,created_at').single();
    if(error)throw error;
    studyProfileAccountId=user.id;studyProfileCache={role:data.role,name:data.full_name,school:data.school_name||'',className:data.class_name||'',createdAt:data.created_at};
  }
  async function deleteStudyProfileForAccount(){
    const {data:authData,error:authError}=await yunexSupabase.auth.getUser();const user=authData?.user;
    if(authError||!user)throw (authError||new Error('Please login again.'));
    const {error}=await yunexSupabase.from('abarox_study_profiles').delete().eq('user_id',user.id);
    if(error)throw error;
    studyProfileCache=null;studyProfileAccountId=user.id;
  }
  function showStudyRoleSetup(role){const select=document.getElementById('studyRoleSelect'),setup=document.getElementById('studyRoleSetup'),home=document.getElementById('studyHome');if(select)select.hidden=true;if(home)home.hidden=true;if(setup)setup.hidden=false;const teacher=role==='teacher';const title=document.getElementById('studySetupTitle'),desc=document.getElementById('studySetupDescription'),classFields=document.getElementById('teacherClassFields'),school=document.getElementById('studySchoolName'),cls=document.getElementById('studyClassName');if(title)title.textContent=teacher?'Create Teacher ID':'Create Student ID';if(desc)desc.textContent=teacher?'Enter your name, school name and class name to create your class.':'Enter your name to create your Student ID. Join a class using your teacher’s invite link.';if(classFields)classFields.hidden=!teacher;if(school)school.required=teacher;if(cls)cls.required=teacher;document.getElementById('studySetupForm')?.setAttribute('data-role',role);}
  function showStudyRoleHome(role){
    const select=document.getElementById('studyRoleSelect'),setup=document.getElementById('studyRoleSetup'),home=document.getElementById('studyHome');if(select)select.hidden=true;if(setup)setup.hidden=true;if(home)home.hidden=false;
    const teacher=role==='teacher';const label=document.getElementById('studyRoleLabel');const hint=document.getElementById('studyRoleHint');const action=document.getElementById('studyPrimaryAction');const title=document.getElementById('studyEmptyTitle');const copy=document.getElementById('studyEmptyText');const subtitle=document.getElementById('studyHubSubtitle');
    if(label)label.textContent=teacher?'Teacher':'Student';if(hint)hint.textContent=teacher?'Your classes':'Your joined classes';if(action)action.textContent=teacher?'Create Class':'Join Class';if(title)title.textContent=teacher?'No classes created yet':'No classes joined yet';if(copy)copy.textContent=teacher?'Create your first class and share its secure join link with students.':'Open a teacher’s class link to join your class.';if(subtitle)subtitle.textContent=teacher?'Teacher · Classes':'Student · Classes';
    const menu=document.getElementById('studyMenuPanel');if(menu)menu.hidden=true;
  }
  async function openStudyHubScreen(){
    const study=document.getElementById('studyHubOverlay');if(!study)return;
    closeChatListOverlay();document.body.classList.add('chat-list-open');document.querySelectorAll('main > .view').forEach(view=>{view.style.visibility='hidden';view.style.pointerEvents='none';});
    study.hidden=false;study.style.display='flex';document.getElementById('openStudyHub')?.classList.add('active');if(!history.state?.abaroxStudyHub){history.pushState({...(history.state||{}),abaroxStudyHub:true},'',location.pathname+location.search+'#study-hub');}
    const select=document.getElementById('studyRoleSelect'),setup=document.getElementById('studyRoleSetup'),home=document.getElementById('studyHome'),menuPanel=document.getElementById('studyMenuPanel');
    if(menuPanel){menuPanel.replaceChildren();menuPanel.hidden=true;}
    if(select)select.hidden=true;if(setup)setup.hidden=true;if(home)home.hidden=true;
    const result=await loadStudyProfileForAccount();
    if(result.error){if(select)select.hidden=false;const welcome=document.querySelector('#studyRoleSelect .study-welcome p');if(welcome)welcome.textContent='Study Hub profile account ke saath save hoga. Please try again after login or database setup.';console.error('Study Hub profile load failed:',result.error);alert('Study Hub profile load nahi hua. Supabase SQL setup check karein: '+result.error.message);}
    else if(studyProfileCache&&(studyProfileCache.role==='teacher'||studyProfileCache.role==='student'))showStudyRoleHome(studyProfileCache.role);
    else if(select)select.hidden=false;
    const viewerId=currentProfileAuthUser?.id;if(viewerId)stopGlobalPresenceForStudy();
  }
  function openPersonalChatList(restore=false){
    closeChatListOverlay();const overlay=document.getElementById('chatListOverlay');const search=document.getElementById('chatListSearch');const box=document.getElementById('chatListResults');if(!overlay)return;
    document.body.classList.add('chat-list-open');document.querySelectorAll('main > .view').forEach(view=>{view.style.visibility='hidden';view.style.pointerEvents='none';});overlay.hidden=false;overlay.setAttribute('aria-hidden','false');overlay.style.display='flex';if(search)search.value='';if(restore)history.replaceState({...history.state,abaroxChatList:true},'',location.href);else history.pushState({...history.state,abaroxChatList:true},'',location.href);resumeGlobalPresenceAfterStudy();if(box){box.replaceChildren();refreshGlobalPresence();}renderChatList().catch(error=>{console.error('Chat list open failed:',error);showChatListMessage('Chats load nahi hui. Dobara koshish karein.');});
  }
  function toggleStudyMenu(){const panel=document.getElementById('studyMenuPanel');if(!panel)return;if(!panel.childElementCount){const role=readStudyRole();const teacher=role==='teacher';const items=teacher?[['classes','▣','My Classes'],['students','♙','Student List'],['assignments','▤','Create Assignment'],['materials','▧','Study Materials'],['submissions','✓','Check Submissions'],['tests','☷','Tests & MCQ'],['attendance','◷','Attendance'],['leave','✉','Leave Applications'],['announcements','◉','Announcements'],['progress','▥','Progress Reports'],['discussion','☏','Class Discussion'],['settings','⚙','Class Settings']]:[['joined','▣','My Class'],['homework','▤','Assignments & Homework'],['materials','▧','Study Materials'],['results','✓','Marks & Feedback'],['tests','☷','Tests & MCQ'],['leave','✉','Leave Applications'],['announcements','◉','Announcements'],['discussion','☏','Class Discussion']];panel.innerHTML=items.map(([key,icon,label])=>`<button type="button" class="study-menu-row" data-study-menu="${key}"><span aria-hidden="true">${icon}</span><b>${label}</b><i aria-hidden="true">›</i></button>`).join('')+`<button type="button" class="study-menu-row study-delete-profile-row" data-study-delete-profile><span aria-hidden="true">⌫</span><b>Delete Profile</b><i aria-hidden="true">›</i></button>`;}panel.hidden=!panel.hidden;const note=document.getElementById('studyNotificationsPanel');if(note)note.hidden=true;}
  function toggleStudyNotifications(){const panel=document.getElementById('studyNotificationsPanel');if(!panel)return;panel.hidden=!panel.hidden;const menu=document.getElementById('studyMenuPanel');if(menu)menu.hidden=true;}

  document.addEventListener('click', async event => {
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
      closeChatListOverlay();
      navigate(viewButton.dataset.view);
      return;
    }

    if (event.target.closest('#profileShortcut')) {
      closeChatListOverlay();
      navigate('profile');
      return;
    }

    if (event.target.closest('.brand')) {
      event.preventDefault();
      closeChatListOverlay();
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
      event.preventDefault();sendHugAction('request');return;
    }
    if (event.target.closest('#declineHug') || event.target.closest('#acceptHug')) {
      document.getElementById('hugOverlay').hidden=true;return;
    }
    const reactionButton = event.target.closest('[data-reaction]');
    if (reactionButton) { appendAnimatedReaction(reactionButton.dataset.reaction, reactionButton.innerText.trim(), reactionButton.querySelector('span')?.textContent || 'Reaction'); document.getElementById('reactionTray').hidden = true; return; }
    if(event.target.closest('#openPersonalChatTop')){event.preventDefault();event.stopPropagation();openPersonalChatList();return;}
    if(event.target.closest('#openExploreTop')){event.preventDefault();event.stopPropagation();navigate('explore');return;}
    if(event.target.closest('#openStudyHub')){event.preventDefault();event.stopPropagation();openStudyHubScreen();return;}
    const studyRole=event.target.closest('[data-study-role]');if(studyRole){const role=studyRole.dataset.studyRole;if(role!=='teacher'&&role!=='student')return;try{sessionStorage.setItem('abaroxStudyPendingRoleV1',role);}catch(_){}showStudyRoleSetup(role);return;}
    const studySetupForm=event.target.closest('#studySetupForm button[type="submit"]')?.closest('#studySetupForm');if(studySetupForm){event.preventDefault();const role=studySetupForm.dataset.role||sessionStorage.getItem('abaroxStudyPendingRoleV1')||'';const name=document.getElementById('studyUserName')?.value.trim()||'';const school=document.getElementById('studySchoolName')?.value.trim()||'';const className=document.getElementById('studyClassName')?.value.trim()||'';if(!name){alert('Please enter your name.');return;}if(role==='teacher'&&(!school||!className)){alert('Please enter School Name and Class Name.');return;}if(role!=='teacher'&&role!=='student')return;const profile={role,name,school:role==='teacher'?school:'',className:role==='teacher'?className:''};const submitButton=studySetupForm.querySelector('button[type=submit]');if(submitButton){submitButton.disabled=true;submitButton.textContent='Saving…';}try{await saveStudyProfileForAccount(profile);sessionStorage.removeItem('abaroxStudyPendingRoleV1');}catch(saveError){alert('Profile save nahi ho paya. Supabase Study Hub SQL setup check karein: '+saveError.message);return;}finally{if(submitButton){submitButton.disabled=false;submitButton.textContent='Continue';}}showStudyRoleHome(role);const title=document.getElementById('studyEmptyTitle'),copy=document.getElementById('studyEmptyText');if(title)title.textContent=role==='teacher'?className:'No class joined yet';if(copy)copy.textContent=role==='teacher'?`${school} · ${name}`:'Join a class using your teacher’s invite link.';return;}
    if(event.target.closest('#studyMenuButton')){toggleStudyMenu();return;}
    if(event.target.closest('#studyNotificationsButton')){toggleStudyNotifications();return;}
    if(event.target.closest('[data-study-delete-profile]')){document.getElementById('studyMenuPanel').hidden=true;if(!confirm('Are you sure you want to delete only your Study Hub Profile? Your ABAROX login/account will not be deleted.'))return;try{await deleteStudyProfileForAccount();const select=document.getElementById('studyRoleSelect'),setup=document.getElementById('studyRoleSetup'),home=document.getElementById('studyHome'),menu=document.getElementById('studyMenuPanel');if(select)select.hidden=false;if(setup)setup.hidden=true;if(home)home.hidden=true;if(menu){menu.hidden=true;menu.replaceChildren();}const welcome=document.querySelector('#studyRoleSelect .study-welcome p');if(welcome)welcome.textContent='Choose Teacher or Student to create a new Study Hub profile.';alert('Study Hub Profile deleted. Choose Teacher or Student to start again.');}catch(deleteError){alert('Profile delete nahi ho paya: '+deleteError.message);}return;}
    const studyMenuItem=event.target.closest('[data-study-menu]');if(studyMenuItem){const item=studyMenuItem.dataset.studyMenu;document.getElementById('studyMenuPanel').hidden=true;alert(studyMenuMessages[item]||'This Study Hub option will be enabled with the secure Study Hub database update.');return;}
    if(event.target.closest('#studyPrimaryAction')){const role=readStudyRole();if(role==='teacher'){const profile=readStudyProfile();if(profile){const title=document.getElementById('studySetupTitle');if(title)title.textContent='Create Another Class';showStudyRoleSetup('teacher');document.getElementById('studyUserName').value=profile.name||'';document.getElementById('studySchoolName').value=profile.school||'';document.getElementById('studyClassName').value='';}}else{alert('Class joining will use a secure teacher-generated class link after backend setup.');}return;}
    if(event.target.closest('#closeChatList')||event.target.id==='chatListOverlay'){event.preventDefault();event.stopPropagation();closeChatListOverlay();return;}
    const listRow=event.target.closest('.chat-list-row');if(listRow){const user={name:listRow.dataset.chatName,handle:listRow.dataset.chatHandle,profileId:listRow.dataset.profileId};activePresenceTargetUserId=null;const presenceStatus=document.getElementById('chatPresenceStatus');setChatOnlineState(false);if(presenceStatus)presenceStatus.hidden=true;activeDemoUser={name:'',handle:''};updateChatHeaderIdentity();const avatar=document.getElementById('chatAvatar');if(avatar){avatar.replaceChildren();avatar.textContent='';avatar.removeAttribute('data-profile-avatar');avatar.removeAttribute('data-remote-avatar');avatar.classList.remove('has-profile-photo');}closeChatListOverlay();history.replaceState({...history.state,abaroxChatList:true},'',location.href);const box=document.getElementById('chatMessages');if(box)box.replaceChildren();navigate('chat');openSupabaseChat(user).then(opened=>{if(!opened&&currentView==='chat')navigate('feed');}).catch(err=>{console.warn(err);if(currentView==='chat')navigate('feed');});return;}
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
    const chatOption=event.target.closest('[data-chat-option]');if(chatOption){document.getElementById('chatOptionsOverlay').hidden=true;const opt=chatOption.dataset.chatOption;if(opt==='lock'){const locks=readChatLocks(),key=chatUserKey(activeDemoUser);if(locks[key]){if(confirm('Remove Chat Lock for '+activeDemoUser.name+'?')){delete locks[key];localStorage.setItem(chatLockStorageKey,JSON.stringify(locks));updateChatLockMenu();alert('Chat lock removed in this local preview.');}}else{const code=prompt('Set a secret code for this chat (at least 4 characters):');if(code&&code.trim().length>=4){hashChatCode(code.trim()).then(hash=>{locks[key]={codeHash:hash,name:activeDemoUser.name,handle:activeDemoUser.handle};localStorage.setItem(chatLockStorageKey,JSON.stringify(locks));updateChatLockMenu();alert('Chat locked and hidden from Chat List. Search with the secret code to open it.');});}else if(code!==null)alert('Code must be at least 4 characters.');}}if(opt==='theme'){const current=document.body.dataset.theme||'dark';saveThemeChoice(current==='light'?'dark':'light');}if(opt==='clear'){if(confirm('Clear this chat from this device? New messages will still appear.')){const viewerId=currentProfileAuthUser?.id;if(!activeChatConversationId||!viewerId){alert('Chat clear nahi ho saki. Pehle apne account se chat kholein.');return;}if(!saveChatClearMarker(activeChatConversationId,viewerId)){alert('Is device par chat clear setting save nahi ho saki. Browser storage check karein.');return;}chatListCache.delete(viewerId);++listRenderVersion;activeChatMessagesForMilestones=[];const box=document.getElementById('chatMessages');if(box){box.replaceChildren();const empty=document.createElement('div');empty.className='chat-empty-state';empty.textContent='This chat is empty.';box.appendChild(empty);}refreshChatMilestones();}}if(opt==='block'&&confirm('Block this person?'))alert('Block option selected. Backend blocking is not connected yet.');return;}
    if(event.target.closest('#chatAttachButton')){document.getElementById('chatAttachOverlay').hidden=false;return;}
    if(event.target.closest('#closeChatAttach')){document.getElementById('chatAttachOverlay').hidden=true;return;}
    const attachChoice=event.target.closest('[data-attach]');if(attachChoice){document.getElementById('chatAttachOverlay').hidden=true;const mode=attachChoice.dataset.attach;if(mode==='gallery')document.getElementById('chatGalleryInput').click();if(mode==='camera')document.getElementById('chatCameraInput').click();if(mode==='music'){const input=document.createElement('input');input.type='file';input.accept='audio/*';input.onchange=()=>{const f=input.files[0];if(f){const bubble=document.createElement('div');bubble.className='chat-bubble sent attachment-bubble';const audio=document.createElement('audio');audio.controls=true;audio.src=URL.createObjectURL(f);bubble.appendChild(audio);addMessageMetaSafe(bubble);document.getElementById('chatMessages').appendChild(bubble);}};input.click();}if(mode==='location'){if(navigator.geolocation)navigator.geolocation.getCurrentPosition(pos=>{const bubble=document.createElement('div');bubble.className='chat-bubble sent';bubble.textContent='📍 Location: '+pos.coords.latitude.toFixed(5)+', '+pos.coords.longitude.toFixed(5);addMessageMetaSafe(bubble);document.getElementById('chatMessages').appendChild(bubble);},()=>alert('Location permission denied or unavailable.'));else alert('Location is not supported on this device.');}return;}
    if (event.target.closest('#gamesButton')) { const overlay=document.getElementById('gamesOverlay'); if(overlay.hidden){history.pushState({...history.state,abaroxGames:true},'',location.href);overlay.hidden=false;} return; }
    if (event.target.closest('#closeGames')) { document.getElementById('gamesOverlay').hidden=true; if(history.state?.abaroxGames)history.back(); return; }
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

  const chatListSearch=document.getElementById('chatListSearch');if(chatListSearch){chatListSearch.addEventListener('input',async()=>{const q=chatListSearch.value.trim();let unlockedKey=null;if(q){const hash=await hashChatCode(q);unlockedKey=Object.entries(readChatLocks()).find(([_,v])=>v.codeHash===hash)?.[0]||null;}renderChatList(q,unlockedKey);if(document.getElementById('chatListHint'))document.getElementById('chatListHint').textContent=unlockedKey?'Secret code matched. Tap the unlocked chat to open it.':'Your ABAROX conversations appear here.';});chatListSearch.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});}

  // Android/browser Back: go to the previous YUNEX screen, not out of the site.
  window.addEventListener('popstate', event => {
    const profilePostOverlay=document.getElementById('profilePostViewOverlay');if(profilePostOverlay&&!profilePostOverlay.hidden){profilePostOverlay.hidden=true;document.body.classList.remove('abarox-post-overlay-open');return;}
    if(exploreDetailOverlay&&!exploreDetailOverlay.hidden){exploreDetailOverlay._restore?.();return;}
    const detailsStep=document.getElementById('postDetailsStep'),photoStep=document.getElementById('photoCreateStep'),photoStudio=document.getElementById('photoEditor');
    if(detailsStep&&!detailsStep.hidden){detailsStep.hidden=true;if(photoStep)photoStep.hidden=false;if(photoStudio)photoStudio.hidden=false;history.replaceState({...event.state,abaroxPhotoDetails:false,abaroxPhotoStudio:true},'',location.href);return;}
    if(event.state?.abaroxChatList){renderView(event.state.view||'feed');openPersonalChatList(true);return;}
    const list=document.getElementById('chatListOverlay');if(list&&!list.hidden){closeChatListOverlay();return;}
    const games=document.getElementById('gamesOverlay');
    if(games && !games.hidden){games.hidden=true;return;}
    const studyOverlay=document.getElementById('studyHubOverlay');if(studyOverlay&&!studyOverlay.hidden){closeChatListOverlay();return;}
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

  function showPostMessage(message, isError = false) {
    const target = document.getElementById('uploadMessage');
    if (!target) return;
    target.hidden = false;
    target.textContent = message;
    target.classList.toggle('validation-error', !!isError);
  }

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

  // ABAROX photo posts: authenticated upload, privacy-aware feed, likes and profile grid.
  const POST_BUCKET = 'abarox-posts';
  const POST_MAX_BYTES = 15 * 1024 * 1024;
  let postPublishBusy = false;

  function extractPostHashtags(caption) {
    return [...new Set((caption.match(/#[\p{L}\p{N}_]{2,40}/gu) || []).map(tag => tag.slice(1).toLowerCase()))].slice(0, 15);
  }

  async function getSignedPostPhoto(path) {
    const { data, error } = await yunexSupabase.storage.from(POST_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  }

  let selectedMusicFile = null;
  let selectedMusicDuration = 0;
  let editedPhotoBlob = null;
  const abText={text:'',x:.5,y:.5,size:.075,color:'#ffffff',font:'sans-serif',bold:true,bg:false};
  const abSticker={text:'',x:.5,y:.65,size:.12,color:'#ffffff',font:'sans-serif',bold:false,bg:false};
  function abRenderLayers(){for(const [id,l] of [['abTextLayer',abText],['abStickerLayer',abSticker]]){const el=document.getElementById(id);if(!el)continue;el.hidden=!l.text;el.textContent=l.text;Object.assign(el.style,{left:l.x*100+'%',top:l.y*100+'%',fontSize:(l.size*100)+'cqw',fontFamily:l.font,fontWeight:l.bold?'bold':'normal',color:l.color,background:l.bg?'#111b':'transparent'});}}
  let photoEditorImage = null;
  let photoEditorObjectUrl = null;
  const photoEditorDefaults = { mode: 'natural', smooth: 0, brightness: 100, contrast: 100, saturation: 100, warmth: 0, sharpness: 0, exposure: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, tint: 0, vibrance: 0, fade: 0, vignette: 0, grain: 0, clarity: 0, dehaze: 0, noiseReduction: 0, lensCorrection: 0, filter: 'original', rotation: 0 };
  let photoEditorValues = { ...photoEditorDefaults };
  let activePhotoAdjustment = 'brightness';
  let photoToolsVisible = true;
  let photoFrameTransform = { scale: 1, x: 0, y: 0 };
  let photoAspectRatio = 'portrait';
  const photoAspectRatios = {portrait:3/4,square:1,landscape:5/4};
  let photoPointers = new Map();
  let photoGestureStart = null;
  const photoAdjustmentMeta = {
    brightness:{label:'BRIGHTNESS',min:50,max:150,base:100}, contrast:{label:'CONTRAST',min:50,max:150,base:100},
    saturation:{label:'SATURATION',min:0,max:200,base:100}, warmth:{label:'TEMPERATURE',min:-50,max:50,base:0},
    sharpness:{label:'SHARPNESS',min:0,max:100,base:0}, smooth:{label:'SMOOTH',min:0,max:100,base:0},
    exposure:{label:'EXPOSURE',min:-100,max:100,base:0},highlights:{label:'HIGHLIGHTS',min:-100,max:100,base:0},
    shadows:{label:'SHADOWS',min:-100,max:100,base:0},whites:{label:'WHITES',min:-100,max:100,base:0},
    blacks:{label:'BLACKS',min:-100,max:100,base:0},tint:{label:'TINT',min:-50,max:50,base:0},
    vibrance:{label:'VIBRANCE',min:-100,max:100,base:0},fade:{label:'FADE',min:0,max:100,base:0},
    vignette:{label:'VIGNETTE',min:0,max:100,base:0},grain:{label:'GRAIN',min:0,max:100,base:0},
    clarity:{label:'CLARITY',min:-100,max:100,base:0},dehaze:{label:'DEHAZE',min:-100,max:100,base:0},
    noiseReduction:{label:'NOISE REDUCTION',min:0,max:100,base:0},lensCorrection:{label:'LENS CORRECTION',min:0,max:100,base:0}
  };
  const photoAdjustmentGroups = {light:['brightness','exposure','contrast','highlights','shadows','whites','blacks'],color:['saturation','vibrance','warmth','tint'],effects:['fade','vignette','grain','smooth'],detail:['sharpness','clarity','dehaze','noiseReduction'],optics:['lensCorrection']};
  let activePhotoAdjustmentGroup='light';
  function showPhotoAdjustmentGroup(group){
    if(!photoAdjustmentGroups[group])return;activePhotoAdjustmentGroup=group;
    document.querySelectorAll('[data-adjust-category]').forEach(b=>b.classList.toggle('active',b.dataset.adjustCategory===group));
    const allowed=photoAdjustmentGroups[group];
    document.querySelectorAll('[data-adjust]').forEach(b=>{b.hidden=!allowed.includes(b.dataset.adjust);});
    const first=allowed.includes(activePhotoAdjustment)?activePhotoAdjustment:allowed[0];setPhotoAdjustment(first);
  }
  function updatePhotoEditorPreview() {
    const previewImage = document.querySelector('#preview img');
    if (!previewImage) return;
    const v = photoEditorValues;
    const stage=document.getElementById('photoStage');if(stage){const ratio=photoAspectRatios[photoAspectRatio]||photoAspectRatios.portrait;stage.style.setProperty("--ab-ratio",String(ratio));stage.style.aspectRatio=`${ratio}`;stage.style.height='auto';}
    const vRatio=document.querySelectorAll('[data-photo-ratio]');vRatio.forEach(button=>button.classList.toggle('selected',button.dataset.photoRatio===photoAspectRatio));
    // Keep the rotated image covering the crop frame at every pan/zoom.
    if(stage && photoEditorImage?.naturalWidth){
      const w=stage.clientWidth,h=stage.clientHeight;
      if(w && h){
        const iw=photoEditorImage.naturalWidth, ih=photoEditorImage.naturalHeight;
        const rotated=Math.abs(v.rotation)%180===90;
        const rw=rotated?ih:iw,rh=rotated?iw:ih;
        const cover=Math.max(w/rw,h/rh), z=photoFrameTransform.scale;
        const maxX=Math.max(0,(rw*cover*z-w)/2),maxY=Math.max(0,(rh*cover*z-h)/2);
        photoFrameTransform.x=Math.max(-maxX,Math.min(maxX,photoFrameTransform.x));
        photoFrameTransform.y=Math.max(-maxY,Math.min(maxY,photoFrameTransform.y));
        previewImage.style.width=(iw*cover)+'px';previewImage.style.height=(ih*cover)+'px';
        previewImage.style.objectFit='fill';
      }
    }
    const modeFactor = v.mode === 'beauty' ? 0.035 : 0.018;
    const blur = Math.max(0, v.smooth) * modeFactor;
    let extra = '';
    if(v.filter==='vivid') extra=' saturate(1.25) contrast(1.08)';
    if(v.filter==='warm') extra=' sepia(.18) saturate(1.08)';
    if(v.filter==='cool') extra=' hue-rotate(12deg) saturate(1.08)';
    if(v.filter==='mono') extra=' grayscale(1)';
    if(v.filter==='soft') extra=' contrast(.94) saturate(.92)';
    const exposure=Math.pow(2,(v.exposure||0)/100);
    const contrastBoost=(v.clarity||0)*0.0015+(v.dehaze||0)*0.001;
    const tintHue=(v.tint||0)*0.18;
    const fadeFilter=(v.fade||0)*0.0015;
    const vibranceBoost=1+(v.vibrance||0)*0.003;
    previewImage.style.filter = `brightness(${v.brightness*exposure}%) contrast(${Math.max(30,v.contrast*(1+contrastBoost))}%) saturate(${Math.max(0,v.saturation*vibranceBoost)}%) sepia(${Math.max(0,v.warmth)/100}) hue-rotate(${Math.min(0,v.warmth)*0.35+tintHue}deg) blur(${Math.max(0,blur-(v.noiseReduction||0)*0.008)}px)${extra} opacity(${1-fadeFilter})`;
    previewImage.style.transform = `translate(${photoFrameTransform.x}px,${photoFrameTransform.y}px) scale(${photoFrameTransform.scale}) rotate(${v.rotation}deg)`;
    document.querySelectorAll('[data-smooth-mode]').forEach(b=>b.classList.toggle('selected',b.dataset.smoothMode===v.mode));
    const meta=photoAdjustmentMeta[activePhotoAdjustment];
    const line=document.getElementById('gestureAdjustment');
    const name=document.getElementById('photoAdjustName');
    const output=document.getElementById('gestureAdjustmentValue');
    if(line&&meta){line.min=meta.min;line.max=meta.max;line.value=v[activePhotoAdjustment];}
    if(name&&meta)name.textContent=meta.label;
    if(output&&meta)output.textContent=String(v[activePhotoAdjustment]);
  }
  function setPhotoAdjustment(key){
    if(!photoAdjustmentMeta[key])return;
    activePhotoAdjustment=key;
    document.querySelectorAll('[data-adjust]').forEach(b=>b.classList.toggle('selected',b.dataset.adjust===key));
    const overlay=document.getElementById('photoGestureAdjustOverlay');if(overlay)overlay.hidden=false;
    updatePhotoEditorPreview();
  }
  function setPhotoToolsVisible(visible){
    photoToolsVisible=!!visible;
    const tools=document.getElementById('photoStudioTools'),top=document.querySelector('.photo-studio-top'),toggle=document.getElementById('photoToolsToggle'),overlay=document.getElementById('photoGestureAdjustOverlay');
    if(tools)tools.hidden=!photoToolsVisible;if(top)top.hidden=!photoToolsVisible;
    if(toggle)toggle.hidden=photoToolsVisible;
    if(overlay)overlay.hidden=!photoToolsVisible||!photoAdjustmentMeta[activePhotoAdjustment];
  }
  function resetPhotoEditor() {
    abText.text='';abSticker.text='';abRenderLayers(); photoEditorValues = { ...photoEditorDefaults }; photoFrameTransform={scale:1,x:0,y:0};photoAspectRatio='portrait';
    activePhotoAdjustment='brightness';activePhotoAdjustmentGroup='light';
    document.querySelectorAll('[data-adjust-category]').forEach(b=>b.classList.toggle('active',b.dataset.adjustCategory==='light'));
    document.querySelectorAll('[data-adjust]').forEach(b=>b.classList.toggle('selected',b.dataset.adjust==='brightness'));
    document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('selected',b.dataset.filter==='original'));
    const filterList=document.getElementById('photoFilterList');if(filterList)filterList.hidden=true;
    const adjustList=document.getElementById('photoAdjustList');if(adjustList)adjustList.hidden=false;
    const note=document.getElementById('photoToolNote');if(note)note.textContent='Choose a setting, then swipe the thin line over the photo to adjust it.';
    editedPhotoBlob=null; setPhotoToolsVisible(true); const initialAdjust=document.getElementById('photoGestureAdjustOverlay');if(initialAdjust)initialAdjust.hidden=true; updatePhotoEditorPreview();
  }
  function initPhotoEditorControls() {
    document.querySelectorAll('[data-photo-ratio]').forEach(button=>{button.hidden=false;button.style.display='';button.textContent=({portrait:'3:4 Portrait',square:'1:1 Square',landscape:'5:4 Wide'})[button.dataset.photoRatio]||button.textContent;button.addEventListener('click',()=>{photoAspectRatio=button.dataset.photoRatio;photoFrameTransform={scale:1,x:0,y:0};editedPhotoBlob=null;updatePhotoEditorPreview();});});
    document.querySelectorAll('[data-adjust-category]').forEach(b=>b.addEventListener('click',()=>showPhotoAdjustmentGroup(b.dataset.adjustCategory)));
    document.querySelectorAll('[data-adjust]').forEach(b=>b.addEventListener('click',()=>setPhotoAdjustment(b.dataset.adjust)));
    showPhotoAdjustmentGroup('light');
    document.getElementById('gestureAdjustment')?.addEventListener('input',e=>{photoEditorValues[activePhotoAdjustment]=Number(e.target.value);editedPhotoBlob=null;updatePhotoEditorPreview();});
    document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{photoEditorValues.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('selected',x===b));editedPhotoBlob=null;updatePhotoEditorPreview();}));
    document.querySelectorAll('[data-photo-tool]').forEach(b=>b.addEventListener('click',()=>{
      const tool=b.dataset.photoTool;document.querySelectorAll('[data-photo-tool]').forEach(x=>x.classList.toggle('active',x===b));
      const adjust=document.getElementById('photoAdjustList'),filters=document.getElementById('photoFilterList'),categories=document.getElementById('photoAdjustCategories'),note=document.getElementById('photoToolNote');
      if(adjust)adjust.hidden=tool==='filters';if(filters)filters.hidden=tool!=='filters';if(categories)categories.hidden=tool!=='adjust';
      if(tool==='rotate'){photoEditorValues.rotation=(photoEditorValues.rotation+90)%360;editedPhotoBlob=null;updatePhotoEditorPreview();if(note)note.textContent='Tap Rotate again to turn the photo by 90°.';}
      else if(tool==='natural'||tool==='beauty'){photoEditorValues.mode=tool;photoEditorValues.smooth=tool==='natural'?Math.max(18,photoEditorValues.smooth):Math.max(30,photoEditorValues.smooth);showPhotoAdjustmentGroup('effects');setPhotoAdjustment('smooth');if(note)note.textContent=tool==='natural'?'Natural Smooth selected.':'Beauty Smooth selected.';editedPhotoBlob=null;updatePhotoEditorPreview();}
      else if(tool==='crop'){if(note)note.textContent='Drag the photo to position it and pinch to zoom. Double tap the photo to hide or show tools.';}
      else if(tool==='more'){if(note)note.textContent='More tools: Reset restores the original adjustments. Photo framing can be changed with finger gestures.';}
      else if(tool==='filters'){if(note)note.textContent='Swipe the filter choices to preview a look.';}
      else {if(note)note.textContent='Swipe the thin white line over the photo to adjust the selected setting.';setPhotoAdjustment('brightness');}
    }));
    document.getElementById('resetPhotoEditor')?.addEventListener('click',resetPhotoEditor);
    document.getElementById('photoToolsToggle')?.addEventListener('click',()=>setPhotoToolsVisible(true));
    
    document.getElementById('photoDetailsNext')?.addEventListener('click',()=>{const a=document.getElementById('photoCreateStep'),b=document.getElementById('postDetailsStep');if(a)a.hidden=true;if(b)b.hidden=false;const im=document.getElementById('abDetailsPreview');if(im){im.src=photoEditorObjectUrl;im.hidden=false;}history.pushState({...history.state,abaroxPhotoDetails:true},'',location.href);});
    document.getElementById('postDetailsBack')?.addEventListener('click',()=>{const a=document.getElementById('photoCreateStep'),b=document.getElementById('postDetailsStep');if(history.state?.abaroxPhotoDetails){history.back();return;}if(a)a.hidden=false;if(b)b.hidden=true;const studio=document.getElementById('photoEditor');if(studio)studio.hidden=false;});
    const stage=document.getElementById('photoStage');
    stage?.addEventListener('pointerdown',e=>{if(e.target.closest('button,input'))return;stage.setPointerCapture?.(e.pointerId);photoPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(photoPointers.size===1)photoGestureStart={x:e.clientX,y:e.clientY,tx:photoFrameTransform.x,ty:photoFrameTransform.y,scale:photoFrameTransform.scale};else if(photoPointers.size===2){const pts=[...photoPointers.values()];photoGestureStart={distance:Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y),scale:photoFrameTransform.scale};}});
    stage?.addEventListener('pointermove',e=>{if(!photoPointers.has(e.pointerId))return;photoPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(photoPointers.size===1&&photoGestureStart&&!('distance'in photoGestureStart)){photoFrameTransform.x=photoGestureStart.tx+(e.clientX-photoGestureStart.x);photoFrameTransform.y=photoGestureStart.ty+(e.clientY-photoGestureStart.y);}else if(photoPointers.size===2&&photoGestureStart?.distance){const pts=[...photoPointers.values()];const distance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);photoFrameTransform.scale=Math.max(1,Math.min(4,photoGestureStart.scale*(distance/photoGestureStart.distance)));}editedPhotoBlob=null;updatePhotoEditorPreview();});
    const endPointer=e=>{photoPointers.delete(e.pointerId);if(photoPointers.size===1){const p=[...photoPointers.values()][0];photoGestureStart={x:p.x,y:p.y,tx:photoFrameTransform.x,ty:photoFrameTransform.y,scale:photoFrameTransform.scale};}else photoGestureStart=null;};
    stage?.addEventListener('pointerup',endPointer);stage?.addEventListener('pointercancel',endPointer);
    stage?.addEventListener('wheel',e=>{if(!photoEditorImage)return;e.preventDefault();photoFrameTransform.scale=Math.max(1,Math.min(4,photoFrameTransform.scale+(e.deltaY<0?.08:-.08)));editedPhotoBlob=null;updatePhotoEditorPreview();},{passive:false});
  }
  initPhotoEditorControls();
  (()=>{
    const $=id=>document.getElementById(id), gallery=$('abGalleryFiles'), grid=$('abGalleryGrid');
    let galleryFiles=[], galleryUrls=[], selected=-1;
    const empty=$('abGalleryEmpty'), galleryPreview=document.createElement('img');
    galleryPreview.className='ab-gallery-preview';galleryPreview.alt='Selected photo';galleryPreview.hidden=true;empty.after(galleryPreview);
    const choose=i=>{selected=i;grid.querySelectorAll('button').forEach((b,j)=>b.classList.toggle('chosen',i===j));if(galleryUrls[i]){galleryPreview.src=galleryUrls[i];galleryPreview.hidden=false;empty.hidden=true;}};
    $('abGalleryNext').onclick=()=>{if(selected<0||!galleryFiles[selected]){gallery.click();return;}const dt=new DataTransfer();dt.items.add(galleryFiles[selected]);fileInput.files=dt.files;fileInput.dispatchEvent(new Event('change',{bubbles:true}));};
    gallery?.addEventListener('change',()=>{galleryUrls.forEach(u=>URL.revokeObjectURL(u));galleryFiles=[...gallery.files].filter(f=>f.type.startsWith('image/')&&f.size<=25*1024*1024);galleryUrls=galleryFiles.map(f=>URL.createObjectURL(f));grid.replaceChildren();galleryUrls.forEach((u,i)=>{const b=document.createElement('button');b.type='button';const im=document.createElement('img');im.src=u;im.alt='Photo '+(i+1);b.append(im);b.onclick=()=>choose(i);grid.append(b);});if(galleryFiles.length){choose(0);$('abGalleryEmpty').hidden=true;}gallery.value='';});
    const panels=['abTextPanel','abStickerPanel'];
    const mode=m=>{const tools=$('photoStudioTools'),main=$('abMainTools');if(!tools)return;tools.hidden=false;main.hidden=m!=='main';$('abToolsBack').hidden=m==='main';panels.forEach(id=>$(id).hidden=id!==m);for(const id of ['photoToolTabs','photoAdjustCategories','photoAdjustList','photoFilterList','photoRatioPicker','photoToolNote']){const el=$(id);if(el)el.hidden=true;}if(m==='filters'){$('photoFilterList').hidden=false;}if(m==='edit'){$('photoAdjustList').hidden=false;$('photoAdjustCategories').hidden=false;showPhotoAdjustmentGroup('light');}if(m==='ratio')$('photoRatioPicker').hidden=false;const overlay=$('photoGestureAdjustOverlay');if(overlay)overlay.hidden=m!=='edit';};
    $('abText').onclick=()=>{mode('abTextPanel');$('abTextInput').value=abText.text;$('abTextInput').focus();};
    $('abTextInput').oninput=e=>{abText.text=e.target.value;abRenderLayers();};
    $('abTextDone').onclick=()=>{document.activeElement?.blur();mode('main');};$('abTextCancel').onclick=()=>{abText.text='';abRenderLayers();mode('main');};
    $('abColor').oninput=e=>{abText.color=e.target.value;abRenderLayers();};$('abFont').onclick=()=>{abText.font=abText.font==='serif'?'sans-serif':'serif';abRenderLayers();};$('abTextBg').onclick=()=>{abText.bg=!abText.bg;abRenderLayers();};$('abAlign').onclick=()=>{abText.x=abText.x===.5?.3:abText.x===.3?.7:.5;abRenderLayers();};
    $('abSticker').onclick=()=>{mode('abStickerPanel');$('abEmoji').value=abSticker.text;$('abEmoji').focus();};$('abStickerDone').onclick=()=>{abSticker.text=$('abEmoji').value;abRenderLayers();mode('main');};$('abStickerRemove').onclick=()=>{abSticker.text='';abRenderLayers();mode('main');};
    $('abFilters').onclick=()=>mode('filters');$('abEdit').onclick=()=>mode('edit');$('abRatio').onclick=()=>mode('ratio');$('abToolsBack').onclick=()=>mode('main');
    $('abAudio').onclick=()=>{const a=$('photoCreateStep'),b=$('postDetailsStep');a.hidden=true;b.hidden=false;$('postMusicFile').click();};
    $('abStudioBack').onclick=()=>{const ed=$('photoEditor');ed.hidden=true;$('photoSelectBox').hidden=false;$('photoCreateStep').classList.remove('has-photo');fileInput.value='';$('preview')?.replaceChildren();if(photoEditorObjectUrl){URL.revokeObjectURL(photoEditorObjectUrl);photoEditorObjectUrl=null;}photoEditorImage=null;editedPhotoBlob=null;photoFrameTransform={scale:1,x:0,y:0};photoAspectRatio='portrait';resetPhotoEditor();const details=$('postDetailsStep');if(details)details.hidden=true;const detailsPreview=$('abDetailsPreview');if(detailsPreview){detailsPreview.removeAttribute('src');detailsPreview.hidden=true;}};
    $('abGalleryClose').onclick=()=>{if(history.length>1)history.back();else renderView('feed');};
    const stage=$('photoStage');for(const [id,l] of [['abTextLayer',abText],['abStickerLayer',abSticker]]){const el=$(id);let drag=null;el.addEventListener('pointerdown',e=>{e.stopPropagation();el.setPointerCapture(e.pointerId);drag=true;});el.addEventListener('pointermove',e=>{if(!drag)return;const r=stage.getBoundingClientRect();l.x=Math.max(.05,Math.min(.95,(e.clientX-r.left)/r.width));l.y=Math.max(.05,Math.min(.95,(e.clientY-r.top)/r.height));abRenderLayers();});el.addEventListener('pointerup',()=>drag=null);el.addEventListener('pointercancel',()=>drag=null);}
    // Dedicated editor sheets. Values are committed only on Done.
    const studio=$('photoEditor'), sheet=document.createElement('div');
    sheet.id='abEditSheet'; sheet.hidden=true;
    sheet.innerHTML='<div class="ab-sheet-handle"></div><div class="ab-sheet-reset"><button type="button" id="abSheetReset">Reset</button></div><div id="abSheetSlider" hidden><span id="abSheetLabel"></span><input type="range" id="abSheetRange" aria-label="Adjustment intensity"><output id="abSheetValue"></output></div><div id="abSheetChoices"></div><div id="abSheetHint"></div><div class="ab-sheet-footer"><button type="button" id="abSheetCancel">Cancel</button><b id="abSheetTitle"></b><button type="button" id="abSheetDone">Done</button></div>';
    studio.append(sheet);
    const detailsTop=$('postDetailsStep')?.querySelector('.post-details-top');if(detailsTop&&!document.getElementById('abCancelPost')){const cancel=document.createElement('button');cancel.type='button';cancel.id='abCancelPost';cancel.textContent='Cancel Post';cancel.className='ab-cancel-post';cancel.addEventListener('click',()=>{if(!confirm('Cancel this post and discard the selected photo and edits?'))return;const details=$('postDetailsStep'),create=$('photoCreateStep'),editor=$('photoEditor'),picker=$('photoSelectBox');if(details)details.hidden=true;if(create)create.hidden=false;if(editor)editor.hidden=true;if(picker)picker.hidden=false;fileInput.value='';$('preview')?.replaceChildren();if(photoEditorObjectUrl){URL.revokeObjectURL(photoEditorObjectUrl);photoEditorObjectUrl=null;}photoEditorImage=null;editedPhotoBlob=null;photoFrameTransform={scale:1,x:0,y:0};photoAspectRatio='portrait';resetPhotoEditor();const detailsPreview=$('abDetailsPreview');if(detailsPreview){detailsPreview.removeAttribute('src');detailsPreview.hidden=true;}const caption=$('captionInput');if(caption)caption.value='';const category=$('categoryInput');if(category)category.selectedIndex=0;const music=$('postMusicFile');if(music)music.value='';selectedMusicFile=null;selectedMusicDuration=0;const musicWrap=$('postMusicPreview');if(musicWrap)musicWrap.hidden=true;const rights=$('musicRightsConfirm');if(rights)rights.checked=false;create?.classList.remove('has-photo');history.replaceState({...history.state,abaroxPhotoStudio:false,abaroxPhotoDetails:false},'',location.href);});detailsTop.insertBefore(cancel,detailsTop.querySelector('span')||null);}
    let sheetType='',snapshot=null,activeKey='',collapsed=false;
    const edits=[['Adjust','', '◩'],['Lux','exposure','✧'],['Brightness','brightness','☼'],['Contrast','contrast','◐'],['Structure','clarity','△'],['Saturation','saturation','◉'],['Warmth','warmth','♨'],['Highlights','highlights','☀'],['Shadows','shadows','◒'],['Fade','fade','◌'],['Vibrance','vibrance','✦'],['Vignette','vignette','◎']];
    const looks=[['Original','original','none'],['Vivid','vivid','saturate(1.25) contrast(1.08)'],['Warm','warm','sepia(.18) saturate(1.08)'],['Cool','cool','hue-rotate(12deg) saturate(1.08)'],['Fade','soft','contrast(.94) saturate(.92)'],['Mono','mono','grayscale(1)']];
    const choices=$('abSheetChoices'),range=$('abSheetRange');
    const refresh=()=>{editedPhotoBlob=null;updatePhotoEditorPreview();};
    function selectEdit(key,label){
      activeKey=key; choices.querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.dataset.key===key));
      const meta=photoAdjustmentMeta[key];$('abSheetSlider').hidden=!meta;
      if(meta){range.min=meta.min;range.max=meta.max;range.value=photoEditorValues[key];$('abSheetLabel').textContent=label;$('abSheetValue').textContent=range.value;}
    }
    function openSheet(type){
      snapshot={...photoEditorValues};sheetType=type;collapsed=false;sheet.hidden=false;studio.classList.add('ab-sheet-open');
      $('abMainTools').hidden=true;$('abToolsBack').hidden=true;$('photoGestureAdjustOverlay').hidden=true;
      $('abSheetTitle').textContent=type==='edit'?'Edit':'Filter';$('abSheetReset').hidden=type!=='edit';
      $('abSheetHint').textContent=type==='filters'?'Tap a filter to preview':'';
      $('abSheetSlider').hidden=true;choices.replaceChildren();choices.className=type==='edit'?'ab-edit-choices':'ab-filter-choices';
      const items=type==='edit'?edits:looks;
      items.forEach(([label,key,art])=>{
        const b=document.createElement('button');b.type='button';b.dataset.key=key;
        const name=document.createElement('small');name.textContent=label;
        const pic=document.createElement('span');
        if(type==='edit'){pic.textContent=art;b.append(name,pic);b.onclick=()=>{if(!key){$('abSheetSlider').hidden=true;activeKey='';choices.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));return;}selectEdit(key,label);};}
        else {const im=document.createElement('img');im.src=photoEditorObjectUrl||'';im.style.filter=art;pic.append(im);b.append(name,pic);b.onclick=()=>{photoEditorValues.filter=key;choices.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b));refresh();};b.classList.toggle('selected',photoEditorValues.filter===key);}
        choices.append(b);
      });
      if(type==='edit'){activeKey='';choices.firstElementChild?.classList.add('selected');}
    }
    function closeSheet(cancel){if(cancel&&snapshot){photoEditorValues={...snapshot};refresh();}sheet.hidden=true;studio.classList.remove('ab-sheet-open');$('abMainTools').hidden=false;$('abToolsBack').hidden=true;sheetType='';}
    $('abEdit').onclick=()=>openSheet('edit');$('abFilters').onclick=()=>openSheet('filters');
    $('abSheetCancel').onclick=()=>closeSheet(true);$('abSheetDone').onclick=()=>closeSheet(false);
    $('abSheetReset').onclick=()=>{const filter=photoEditorValues.filter;photoEditorValues={...photoEditorDefaults,filter,rotation:photoEditorValues.rotation};refresh();if(activeKey)selectEdit(activeKey,edits.find(x=>x[1]===activeKey)?.[0]||activeKey);};
    range.oninput=()=>{if(!photoAdjustmentMeta[activeKey])return;photoEditorValues[activeKey]=Number(range.value);$('abSheetValue').textContent=range.value;refresh();};
    let touchY=null;sheet.querySelector('.ab-sheet-handle').addEventListener('pointerdown',e=>{touchY=e.clientY;e.currentTarget.setPointerCapture(e.pointerId);});
    sheet.querySelector('.ab-sheet-handle').addEventListener('pointerup',e=>{if(touchY!==null&&Math.abs(e.clientY-touchY)>20){collapsed=e.clientY>touchY;sheet.classList.toggle('ab-sheet-compact',collapsed);}touchY=null;});
    fileInput?.addEventListener('change',()=>{mode('main');requestAnimationFrame(()=>{updatePhotoEditorPreview();abRenderLayers();});});
    window.addEventListener('resize',()=>{if(photoEditorImage){updatePhotoEditorPreview();abRenderLayers();}});
  })();

  async function renderEditedPhotoBlob(file) {
    if (!file || !photoEditorImage) return null;
    const values=photoEditorValues;
    const image=photoEditorImage;
    const scale=Math.min(1, 4096/Math.max(image.naturalWidth,image.naturalHeight));
    const sourceWidth=Math.max(1,Math.round(image.naturalWidth*scale)),sourceHeight=Math.max(1,Math.round(image.naturalHeight*scale));
    const ratio=photoAspectRatios[photoAspectRatio]||photoAspectRatios.portrait;
    const canvas=document.createElement('canvas');const maxSide=2048;canvas.width=ratio>=1?maxSide:Math.round(maxSide*ratio);canvas.height=ratio>=1?Math.round(maxSide/ratio):maxSide;
    const ctx=canvas.getContext('2d',{alpha:false});
    const blur=Math.max(0,values.smooth)*(values.mode==='beauty'?0.035:0.018);
    let preset='';if(values.filter==='vivid')preset=' saturate(1.25) contrast(1.08)';if(values.filter==='warm')preset=' sepia(.18) saturate(1.08)';if(values.filter==='cool')preset=' hue-rotate(12deg) saturate(1.08)';if(values.filter==='mono')preset=' grayscale(1)';if(values.filter==='soft')preset=' contrast(.94) saturate(.92)';
    const exportExposure=Math.pow(2,(values.exposure||0)/100);const exportContrast=Math.max(30,values.contrast*(1+(values.clarity||0)*0.0015+(values.dehaze||0)*0.001));const exportSaturation=Math.max(0,values.saturation*(1+(values.vibrance||0)*0.003));ctx.filter=`brightness(${values.brightness*exportExposure}%) contrast(${exportContrast}%) saturate(${exportSaturation}%) sepia(${Math.max(0,values.warmth)/100}) hue-rotate(${Math.min(0,values.warmth)*0.35+(values.tint||0)*0.18}deg) opacity(${1-(values.fade||0)*0.0015})${preset}`;
    const stageRect=document.getElementById('photoStage')?.getBoundingClientRect();const rotated=Math.abs(values.rotation)%180===90;const rotatedWidth=rotated?sourceHeight:sourceWidth,rotatedHeight=rotated?sourceWidth:sourceHeight;const coverScale=Math.max(canvas.width/rotatedWidth,canvas.height/rotatedHeight);const panX=stageRect?.width?photoFrameTransform.x*(canvas.width/stageRect.width):0;const panY=stageRect?.height?photoFrameTransform.y*(canvas.height/stageRect.height):0;ctx.translate(canvas.width/2+panX,canvas.height/2+panY);ctx.rotate(values.rotation*Math.PI/180);ctx.scale(coverScale*photoFrameTransform.scale,coverScale*photoFrameTransform.scale);ctx.drawImage(image,-sourceWidth/2,-sourceHeight/2,sourceWidth,sourceHeight);ctx.setTransform(1,0,0,1,0,0);
    if(blur>0){
      const softened=document.createElement('canvas');softened.width=canvas.width;softened.height=canvas.height;
      const sctx=softened.getContext('2d');sctx.filter=`blur(${Math.min(2.5,blur)}px)`;sctx.drawImage(canvas,0,0);ctx.save();ctx.globalAlpha=Math.min(.32,values.smooth/320);ctx.filter='none';ctx.drawImage(softened,0,0);ctx.restore();
    }
    // A restrained edge-contrast pass approximates sharpening without replacing the source original.
    if(values.sharpness>0){ctx.save();ctx.globalAlpha=Math.min(.16,values.sharpness/650);ctx.globalCompositeOperation='overlay';ctx.filter='contrast(145%)';ctx.drawImage(canvas,0,0);ctx.restore();}
    for(const layer of [abText,abSticker]){if(!layer.text)continue;ctx.save();const fontSize=canvas.width*layer.size;ctx.font=`${layer.bold?'bold ':''}${fontSize}px ${layer.font}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=layer.color;const lines=layer.text.split('\n');const x=canvas.width*layer.x,y=canvas.height*layer.y;const lineHeight=fontSize*1.2;const width=Math.max(...lines.map(t=>ctx.measureText(t).width));if(layer.bg){ctx.fillStyle='#111111bb';ctx.fillRect(x-width/2-fontSize*.2,y-lines.length*lineHeight/2,width+fontSize*.4,lines.length*lineHeight);ctx.fillStyle=layer.color;}lines.forEach((t,i)=>ctx.fillText(t,x,y+(i-(lines.length-1)/2)*lineHeight));ctx.restore();}
    return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));
  }

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    const preview = document.getElementById('preview');
    preview.replaceChildren();
    const editor=document.getElementById('photoEditor'); if(editor) editor.hidden=!file;
    photoEditorImage=null; editedPhotoBlob=null;photoFrameTransform={scale:1,x:0,y:0};photoAspectRatio='portrait';
    if (photoEditorObjectUrl) URL.revokeObjectURL(photoEditorObjectUrl);
    photoEditorObjectUrl=null;
    const detailsPreview=document.getElementById('abDetailsPreview');if(detailsPreview){detailsPreview.removeAttribute('src');detailsPreview.hidden=true;}
    const details=document.getElementById('postDetailsStep');if(details)details.hidden=true;
    const createStep=document.getElementById('photoCreateStep');if(createStep)createStep.hidden=false;
    if (!file) return;
    if (!file.type.startsWith('image/')) { fileInput.value = ''; showPostMessage('Abhi sirf photo posts allowed hain. Video/Reels baad ke phase mein aayenge.', true); if(editor)editor.hidden=true; return; }
    if(file.size>25*1024*1024){fileInput.value='';showPostMessage('Photo 25 MB se chhoti honi chahiye.',true);if(editor)editor.hidden=true;return;}
    photoEditorObjectUrl=URL.createObjectURL(file);
    const element = document.createElement('img');
    element.alt = 'Photo preview';
    element.decoding = 'async';
    element.loading = 'eager';
    element.draggable = false;
    element.style.cssText = 'display:block;width:100%;height:100%;max-width:none;max-height:none;object-fit:cover;opacity:1;visibility:visible;';
    // Mount the image before assigning its URL. Some Android WebViews can
    // complete a local object-URL load before the image is attached to the DOM.
    preview.appendChild(element);
    resetPhotoEditor();
    let photoPreviewResolved=false;
    const finishPhotoPreview=()=>{
      if(photoPreviewResolved||!element.naturalWidth||!element.naturalHeight)return;
      photoPreviewResolved=true;
      photoEditorImage=element;
      const createStep=document.getElementById('photoCreateStep');if(createStep)createStep.classList.add('has-photo');
      const selectBox=document.getElementById('photoSelectBox');if(selectBox)selectBox.hidden=true;
      const editor=document.getElementById('photoEditor');if(editor)editor.hidden=false;
      const stage=document.getElementById('photoStage');
      if(stage){stage.getBoundingClientRect();stage.classList.add('has-selected-photo');}
      const paintPreview=()=>{
        if(!stage||!photoEditorImage)return;
        const rect=stage.getBoundingClientRect();
        if(rect.width>0&&rect.height>0){updatePhotoEditorPreview();abRenderLayers();}
        else requestAnimationFrame(paintPreview);
      };
      requestAnimationFrame(paintPreview);
      if(window.ResizeObserver&&stage){
        const observer=new ResizeObserver(()=>{
          const rect=stage.getBoundingClientRect();
          if(rect.width>0&&rect.height>0&&photoEditorImage){updatePhotoEditorPreview();abRenderLayers();observer.disconnect();}
        });
        observer.observe(stage);
      }
    };
    element.onload=finishPhotoPreview;
    element.onerror=()=>{
      photoPreviewResolved=true;preview.replaceChildren();
      if(editor)editor.hidden=true;
      const selectBox=document.getElementById('photoSelectBox');if(selectBox)selectBox.hidden=false;
      showPostMessage('Photo preview load nahi ho paya. Dobara photo select karein.',true);
    };
    element.src=photoEditorObjectUrl;
    // Android WebViews occasionally miss the load event for local object URLs.
    // decode() provides a second, safe route to the same one-time ready handler.
    if(typeof element.decode==='function')element.decode().then(finishPhotoPreview).catch(()=>{});

  });

  document.getElementById('postMusicFile')?.addEventListener('change', async event=>{
    const file=event.target.files?.[0]||null; selectedMusicFile=file; selectedMusicDuration=0;
    const wrap=document.getElementById('postMusicPreview'),audio=document.getElementById('postMusicAudio'),name=document.getElementById('postMusicName');
    if(!file){if(wrap)wrap.hidden=true;return;}
    if(!file.type.startsWith('audio/')){event.target.value='';selectedMusicFile=null;showPostMessage('Audio file select karein.',true);return;}
    if(file.size>10*1024*1024){event.target.value='';selectedMusicFile=null;showPostMessage('Audio file 10 MB se chhoti honi chahiye.',true);return;}
    const url=URL.createObjectURL(file); if(audio){audio.src=url;audio.onloadedmetadata=()=>{selectedMusicDuration=Number(audio.duration)||0;if(selectedMusicDuration>60){event.target.value='';selectedMusicFile=null;audio.removeAttribute('src');audio.load();if(wrap)wrap.hidden=true;showPostMessage('Music clip 60 seconds ya usse chhota hona chahiye.',true);}else if(selectedMusicDuration>0){if(wrap)wrap.hidden=false;}};}
    if(name)name.textContent=file.name;
  });

  async function publishPhotoPost() {
    if (postPublishBusy) return;
    const file = fileInput?.files?.[0];
    const caption = document.getElementById('captionInput')?.value.trim() || '';
    const categoryValue = document.getElementById('categoryInput')?.value || '';
    const category = categoryValue === 'Choose a category' ? null : categoryValue;
    if (!yunexSupabase) { showPostMessage('Supabase connection available nahi hai. Configuration check karein.', true); return; }
    const { data: sessionResult, error: sessionError } = await yunexSupabase.auth.getSession();
    const user = sessionResult?.session?.user;
    if (sessionError || !user) { showPostMessage('Photo publish karne ke liye pehle ABAROX mein login karein.', true); return; }
    if (!file) { showPostMessage('Pehle apne phone se ek photo select karein.', true); return; }
    if (!file.type.startsWith('image/')) { showPostMessage('Abhi sirf photo posts allowed hain.', true); return; }
    if (file.size > 25 * 1024 * 1024) { showPostMessage('Photo 25 MB se chhoti honi chahiye.', true); return; }
    if(!photoEditorImage){showPostMessage('Pehle photo select karein.',true);return;}
    if (selectedMusicFile && !document.getElementById('musicRightsConfirm')?.checked) { showPostMessage('Music publish karne se pehle copyright permission confirmation zaroori hai.', true); return; }
    if (selectedMusicFile && (!selectedMusicDuration || selectedMusicDuration > 60)) { showPostMessage('Music clip 60 seconds ya usse chhota hona chahiye.', true); return; }
    if(selectedMusicFile){const {data:creatorProfile,error:creatorError}=await yunexSupabase.from('profiles').select('music_suspended_until,music_violation_count').eq('id',user.id).maybeSingle();if(creatorError){showPostMessage('Music permission status verify nahi ho saka. Database update check karein.',true);return;}if(creatorProfile?.music_suspended_until&&new Date(creatorProfile.music_suspended_until)>new Date()){showPostMessage('Repeated valid copyright reports ke karan music upload temporarily paused hai.',true);return;}if(Number(creatorProfile?.music_violation_count||0)>0&&Number(creatorProfile?.music_violation_count||0)<3&&!confirm(`Your account has ${creatorProfile.music_violation_count} valid music copyright strike(s). Only upload audio you own or are licensed to use. A third valid strike pauses music uploads for 30 days. Continue?`))return;}

    const button = document.getElementById('demoPost'); postPublishBusy = true;
    if (button) { button.disabled = true; button.textContent = 'Posting…'; }
    showPostMessage('Photo securely upload ho rahi hai…');
    const originalExt = file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
    const token=crypto.randomUUID();
    const originalPath=`${user.id}/original/${token}.${originalExt}`;
    const editedPath=`${user.id}/photos/${token}.jpg`;
    const musicPath=selectedMusicFile?`${user.id}/music/${token}-${selectedMusicFile.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-70)}`:null;
    const uploadedPaths=[];
    try {
      const {error:originalError}=await yunexSupabase.storage.from(POST_BUCKET).upload(originalPath,file,{contentType:file.type,upsert:false,cacheControl:'3600'});
      if(originalError)throw originalError; uploadedPaths.push(originalPath);
      const needsEdit=!!abText.text||!!abSticker.text||photoAspectRatio!=='original'||Object.entries(photoEditorValues).some(([k,v])=>v!==photoEditorDefaults[k])||photoFrameTransform.scale!==1||photoFrameTransform.x!==0||photoFrameTransform.y!==0;
      let displayPath=originalPath;
      if(needsEdit){
        const blob=await renderEditedPhotoBlob(file);
        if(!blob)throw new Error('Edited photo export nahi ho saka.');
        const {error}=await yunexSupabase.storage.from(POST_BUCKET).upload(editedPath,blob,{contentType:'image/jpeg',upsert:false,cacheControl:'3600'});
        if(error)throw error;uploadedPaths.push(editedPath);displayPath=editedPath;
      }
      if(selectedMusicFile){const {error}=await yunexSupabase.storage.from(POST_BUCKET).upload(musicPath,selectedMusicFile,{contentType:selectedMusicFile.type,upsert:false,cacheControl:'3600'});if(error)throw error;uploadedPaths.push(musicPath);}
      const hashtags=extractPostHashtags(caption);
      const postPayload={user_id:user.id,image_path:displayPath,original_image_path:originalPath,caption,hashtags,category,music_path:musicPath,music_title:selectedMusicFile?.name||null,music_duration:selectedMusicDuration||null,comments_enabled:document.getElementById('postCommentsEnabled')?.checked!==false};
      const {error:insertError}=await yunexSupabase.from('abarox_posts').insert(postPayload);
      if(insertError)throw insertError;
      document.getElementById('captionInput').value='';document.getElementById('categoryInput').selectedIndex=0;fileInput.value='';document.getElementById('preview').replaceChildren();document.getElementById('photoEditor').hidden=true;history.replaceState({...history.state,abaroxPhotoDetails:false,abaroxPhotoStudio:false},'',location.href);const a=document.getElementById('photoCreateStep'),b=document.getElementById('postDetailsStep');if(a)a.hidden=false;if(b)b.hidden=true;const selectBox=document.getElementById('photoSelectBox');if(selectBox)selectBox.hidden=false;if(a)a.classList.remove('has-photo');
      const musicInput=document.getElementById('postMusicFile');if(musicInput)musicInput.value='';selectedMusicFile=null;selectedMusicDuration=0;const musicWrap=document.getElementById('postMusicPreview');if(musicWrap)musicWrap.hidden=true;const rights=document.getElementById('musicRightsConfirm');if(rights)rights.checked=false;const commentsToggle=document.getElementById('postCommentsEnabled');if(commentsToggle)commentsToggle.checked=true;resetPhotoEditor();
      showPostMessage('Photo successfully publish ho gayi!');await loadPhotoFeed();await loadCurrentUserPhotoPosts(user);renderView('feed');
    } catch (error) {
      if(uploadedPaths.length)await yunexSupabase.storage.from(POST_BUCKET).remove(uploadedPaths).catch(()=>{});
      console.error('ABAROX photo publish failed:',error);showPostMessage(error?.message||'Photo publish nahi ho saki. Database migration aur Storage policies check karein.',true);
    } finally {postPublishBusy=false;if(button){button.disabled=false;button.textContent='Post photo';}}
  }

  if (document.getElementById('demoPost')) document.getElementById('demoPost').addEventListener('click', publishPhotoPost);

  function formatPostTime(value){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';return d.toLocaleDateString([], {day:'2-digit',month:'short'})+' · '+d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:true});}
  function openPostCommentSheet(post,panel,article){
    if(post.comments_enabled===false)return;
    const overlay=document.getElementById('commentSheetOverlay'),body=document.getElementById('commentSheetBody');if(!overlay||!body)return;
    body.replaceChildren(panel);panel.hidden=false;overlay.hidden=false;overlay.dataset.postId=post.id;
    const title=document.getElementById('commentSheetTitle');if(title)title.textContent='Comments';
    const input=panel.querySelector('.comment-composer input');if(input)window.setTimeout(()=>input.focus({preventScroll:true}),180);
    panel.dataset.returnPostId=post.id;
  }
  function closePostCommentSheet(){
    const overlay=document.getElementById('commentSheetOverlay');const body=document.getElementById('commentSheetBody');if(!overlay||!body)return;
    const panel=body.querySelector('.post-comments');if(panel){const postId=panel.dataset.returnPostId;const card=document.querySelector(`.real-post-card[data-post-id="${CSS.escape(postId||'')}"]`);if(card)card.append(panel);panel.hidden=true;}
    overlay.hidden=true;overlay.dataset.postId='';
  }
  document.getElementById('closeCommentSheet')?.addEventListener('click',closePostCommentSheet);
  document.getElementById('commentSheetOverlay')?.addEventListener('click',e=>{if(e.target.id==='commentSheetOverlay')closePostCommentSheet();});
  function appendCaptionWithHashtags(node, text) {
    const value = String(text || '');
    const pattern = /(^|\s)(#[\p{L}\p{N}_]+)/gu;
    let last = 0, match;
    while ((match = pattern.exec(value)) !== null) {
      const start = match.index + match[1].length;
      if (start > last) node.append(document.createTextNode(value.slice(last, start)));
      const tag = match[2].slice(1).toLowerCase();
      const link = document.createElement('button');
      link.type = 'button'; link.className = 'post-hashtag-link'; link.textContent = match[2];
      link.setAttribute('aria-label', `Explore posts with hashtag ${match[2]}`);
      link.addEventListener('click', () => openHashtagExplore(tag));
      node.append(link);
      last = start + match[2].length;
    }
    if (last < value.length) node.append(document.createTextNode(value.slice(last)));
  }

  function openHashtagExplore(tag) {
    const clean = String(tag || '').replace(/^#/, '').trim().toLowerCase();
    if (!clean) return;
    const input = document.getElementById('exploreSearch');
    if (input) input.value = '#' + clean;
    const result = document.getElementById('hashtagExploreFeed');
    const publicFeed = document.getElementById('explorePublicFeed');
    if (result) result.hidden = false;
    if (publicFeed) publicFeed.hidden = true;
    const heading = document.getElementById('hashtagExploreHeading');
    if (heading) { heading.hidden = false; heading.textContent = `Posts with #${clean}`; }
    const categories = document.getElementById('exploreCategories');
    if (categories) categories.hidden = true;
    const notice = document.getElementById('exploreSearchResults');
    if (notice) { notice.hidden = true; notice.replaceChildren(); }
    renderView('explore');
    loadPhotoFeed(clean, 'hashtagExploreFeed');
  }

  async function recordPostShare(post){
    try{const {data:auth}=await yunexSupabase.auth.getSession();const user=auth?.session?.user;if(!user)return;const {error}=await yunexSupabase.from('abarox_post_shares').upsert({user_id:user.id,post_id:post.id},{onConflict:'user_id,post_id',ignoreDuplicates:true});if(error)throw error;}catch(e){console.warn('Post share count was not recorded:',e.message);}
  }

  function createPostCard(post, profile, imageUrl, liked, likeCount, musicUrl = null, starred = false, isOwner = false) {
    const article=document.createElement('article');article.className='post panel real-post-card';article.dataset.postId=post.id;
    const head=document.createElement('div');head.className='post-head';
    const avatar=document.createElement('div');avatar.className='userpic post-profile-avatar';avatar.textContent=(profile?.full_name||'A').split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();
    if(profile?.avatar_path){const avatarUrl=/^https?:\/\//i.test(profile.avatar_path)?profile.avatar_path:yunexSupabase.storage.from('avatars').getPublicUrl(profile.avatar_path).data?.publicUrl;if(avatarUrl){const avatarImage=document.createElement('img');avatarImage.className='post-profile-avatar-image';avatarImage.src=avatarUrl;avatarImage.alt=(profile?.full_name||'User')+' profile photo';avatarImage.loading='lazy';avatar.replaceChildren(avatarImage);}}
    const author=document.createElement('div');author.className='post-user-text';const name=document.createElement('b');name.className='post-author-name'+(post.user_id===FOUNDER_AUTH_ID?' abarox-founder-name':'');name.textContent=profile?.full_name||'ABAROX User';if(post.user_id===FOUNDER_AUTH_ID){const crown=document.createElement('span');crown.className='post-founder-crown founder-crown-mark';crown.innerHTML='<svg viewBox="0 0 36 28" aria-hidden="true" focusable="false"><path d="M4 9 11 13 18 3 25 13 32 9 29 23H7Z" fill="#c88b18" stroke="#70470b" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 9 11 13 18 3 18 23H7Z" fill="#f7d66e" opacity=".72"/><path d="M18 3 25 13 32 9 29 23H18Z" fill="#9a6410" opacity=".55"/><path d="M11 13 18 3 18 23H7Z" fill="#ffedaa" opacity=".32"/><path d="M18 3 25 13 18 23Z" fill="#eab43e" opacity=".7"/><path d="M7 19H29L28 24H8Z" fill="#f2c34e" stroke="#87550d" stroke-width=".9"/><path d="M9 21H27" stroke="#fff0b6" stroke-width="1.1" stroke-linecap="round"/><circle cx="11" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="18" cy="4.2" r="1.8" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="25" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/></svg>';crown.setAttribute('aria-label','ABAROX Founder');crown.title='ABAROX Founder';name.append(crown);}const accountId=document.createElement('small');accountId.className='post-account-id';accountId.textContent=profile?.is_private?'':(profile?.yunex_id||profile?.abarox_id||'');const posted=document.createElement('small');posted.className='post-time-label';posted.textContent=formatPostTime(post.created_at);author.append(name,accountId,posted);head.append(avatar,author);
    const profileTarget={profile_id:post.user_id,full_name:profile?.full_name||'ABAROX User',username:profile?.username||'',avatar_path:profile?.avatar_path||'',is_private:!!profile?.is_private,abarox_id:profile?.is_private?'':(profile?.yunex_id||profile?.abarox_id||'')};
    [avatar,name].forEach(el=>{el.classList.add('post-profile-link');el.setAttribute('role','button');el.setAttribute('tabindex','0');el.setAttribute('aria-label','Open '+profileTarget.full_name+' profile');el.addEventListener('click',e=>{e.stopPropagation();openSearchedProfile(profileTarget);});el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openSearchedProfile(profileTarget);}});});
    const more=document.createElement('button');more.type='button';more.className='post-more-button';more.textContent='⋮';more.setAttribute('aria-label','Post options');head.append(more);
    const meta=document.createElement('div');meta.className='post-caption-top';
    const likes=document.createElement('b');likes.className='post-like-count';likes.textContent=`${likeCount.toLocaleString('en-IN')} Likes`;
    const caption=document.createElement('p');caption.className='caption';appendCaptionWithHashtags(caption,post.caption||'');
    const moreText=document.createElement('button');moreText.type='button';moreText.className='caption-more';moreText.textContent='More';moreText.addEventListener('click',()=>{caption.classList.toggle('caption-expanded');moreText.textContent=caption.classList.contains('caption-expanded')?'Less':'More';});
    if(post.likes_count_visible!==false)meta.append(likes);meta.append(caption,moreText);
    const mediaFrame=document.createElement('div');mediaFrame.className='post-media-frame';
    const image=document.createElement('img');image.className='real-post-image';image.src=imageUrl;image.alt='ABAROX photo post';image.loading='lazy';image.decoding='async';image.setAttribute('role','button');image.setAttribute('tabindex','0');image.setAttribute('aria-label','Double tap to zoom or restore photo');const setPhotoZoom=(zoomed,x,y)=>{if(zoomed){const r=image.getBoundingClientRect();image.style.setProperty('--photo-zoom-origin',`${Math.max(0,Math.min(100,((x-r.left)/r.width)*100))}% ${Math.max(0,Math.min(100,((y-r.top)/r.height)*100))}%`);}image.classList.toggle('photo-zoomed',zoomed);image.setAttribute('aria-pressed',zoomed?'true':'false');};let lastPhotoTap=0,lastPhotoPoint=null,lastTouchZoomAt=0;image.addEventListener('pointerup',e=>{if(e.pointerType==='mouse')return;if(image.classList.contains('photo-zoomed')){setPhotoZoom(false);lastPhotoTap=0;lastPhotoPoint=null;return;}const now=Date.now(),point={x:e.clientX,y:e.clientY};if(now-lastPhotoTap<360&&lastPhotoPoint&&Math.hypot(point.x-lastPhotoPoint.x,point.y-lastPhotoPoint.y)<42){setPhotoZoom(true,point.x,point.y);lastTouchZoomAt=Date.now();lastPhotoTap=0;lastPhotoPoint=null;}else{lastPhotoTap=now;lastPhotoPoint=point;}});image.addEventListener('dblclick',e=>{e.preventDefault();if(Date.now()-lastTouchZoomAt<600)return;if(!image.classList.contains('photo-zoomed'))setPhotoZoom(true,e.clientX,e.clientY);else setPhotoZoom(false);});image.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setPhotoZoom(!image.classList.contains('photo-zoomed'));}});mediaFrame.append(image);
    const actions=document.createElement('div');actions.className='post-actions feed-action-row';
    const like=document.createElement('button');like.type='button';like.className=`post-like-button${liked?' liked':''}`;like.innerHTML=`<svg class="post-heart-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.7c0 5.1-8.8 11-8.8 11s-8.8-5.9-8.8-11A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.8 2.3Z"/></svg> <span>Like</span>`;like.addEventListener('click',()=>togglePostLike(post,like));
    const comment=document.createElement('button');comment.type='button';comment.className='post-comment-button';comment.innerHTML='◯ <span>Comment</span>';comment.disabled=post.comments_enabled===false;
    const share=document.createElement('button');share.type='button';share.className='post-share-button';share.innerHTML='↗ <span>Share</span>';share.addEventListener('click',async()=>{const url=location.href.split('#')[0]+'#post-'+encodeURIComponent(post.id);try{if(navigator.share){await navigator.share({title:'ABAROX post',text:post.caption||'See this post on ABAROX',url});await recordPostShare(post);}else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);await recordPostShare(post);share.querySelector('span').textContent='Copied';setTimeout(()=>share.querySelector('span').textContent='Share',1400);}else alert('Share link: '+url);}catch(e){if(e?.name!=='AbortError')console.warn('Share unavailable:',e);}});
    const star=document.createElement('button');star.type='button';star.className='post-star-button'+(starred?' starred':'');star.textContent=starred?'★':'☆';star.setAttribute('aria-label','Star post');star.addEventListener('click',async()=>{const {data}=await yunexSupabase.auth.getSession();const user=data?.session?.user;if(!user){showPostMessage('Star karne ke liye login karein.',true);return;}star.disabled=true;try{const {data:old,error:findErr}=await yunexSupabase.from('abarox_starred_posts').select('post_id').eq('user_id',user.id).eq('post_id',post.id).maybeSingle();if(findErr)throw findErr;if(old){const {error}=await yunexSupabase.from('abarox_starred_posts').delete().eq('user_id',user.id).eq('post_id',post.id);if(error)throw error;star.textContent='☆';star.classList.remove('starred');}else{const {error}=await yunexSupabase.from('abarox_starred_posts').insert({user_id:user.id,post_id:post.id});if(error)throw error;star.textContent='★';star.classList.add('starred');}}catch(e){alert('Star save nahi hua. Pehle ABAROX Home Feed SQL setup run karein. '+e.message);}finally{star.disabled=false;}});
    actions.append(like,comment,share,star);article.append(head,mediaFrame,actions,meta);
    const menu=document.createElement('div');menu.className='post-report-menu';menu.hidden=true;
    if(!isOwner){
    const report=document.createElement('button');report.type='button';report.textContent='Report Post';report.addEventListener('click',async()=>{menu.hidden=true;const reasons=['Spam or misleading','Harassment or bullying','Hate or abusive content','Nudity or sexual content','Violence or dangerous content','Copyright or intellectual property','Other'];const choice=prompt('Report reason:\n'+reasons.map((x,i)=>`${i+1}. ${x}`).join('\n')+'\n\nNumber select karein (1-7):','1');if(choice===null)return;const reason=reasons[Number(choice)-1];if(!reason){alert('Valid report reason select karein.');return;}const {data}=await yunexSupabase.auth.getSession();const user=data?.session?.user;if(!user){alert('Report karne ke liye login karein.');return;}const {error}=await yunexSupabase.from('abarox_post_reports').insert({post_id:post.id,reporter_id:user.id,reported_user_id:post.user_id,reason});if(error)alert('Report submit nahi hui. Home Feed SQL setup run karein. '+error.message);else alert('Report ABAROX Admin ko bhej di gayi hai.');});menu.append(report);
    const notInterested=document.createElement('button');notInterested.type='button';notInterested.className='post-not-interested-action';notInterested.textContent='Not Interested';notInterested.addEventListener('click',async()=>{menu.hidden=true;const {data:auth}=await yunexSupabase.auth.getSession();const viewer=auth?.session?.user;if(!viewer){showPostMessage('Login karke recommendation hide karein.',true);return;}try{const {error}=await yunexSupabase.from('abarox_post_not_interested').upsert({user_id:viewer.id,post_id:post.id,hashtags:Array.isArray(post.hashtags)?post.hashtags:[]},{onConflict:'user_id,post_id'});if(error)throw error;article.remove();showPostMessage('Post aapke feed se hata di gayi.');if(currentView==='feed')loadPhotoFeed();}catch(e){alert('Not Interested save nahi hua. Supabase SQL migration run karein. '+e.message);}});menu.append(notInterested);
    }
    if(isOwner){
      const edit=document.createElement('button');edit.type='button';edit.className='post-edit-action';edit.textContent='Edit Post';edit.addEventListener('click',async()=>{menu.hidden=true;const {data:auth}=await yunexSupabase.auth.getSession();const owner=auth?.session?.user;if(!owner||owner.id!==post.user_id){alert('Sirf post owner edit kar sakta hai.');return;}const captionValue=prompt('Edit caption and hashtags:',post.caption||'');if(captionValue===null)return;const commentsEnabled=confirm('Comments ON rakhna hai? OK = ON, Cancel = OFF');const likesVisible=confirm('Like count dikhana hai? OK = ON, Cancel = OFF');edit.disabled=true;try{const {data:updated,error}=await yunexSupabase.from('abarox_posts').update({caption:captionValue,hashtags:extractPostHashtags(captionValue),comments_enabled:commentsEnabled,likes_count_visible:likesVisible}).eq('id',post.id).eq('user_id',owner.id).select('id').maybeSingle();if(error)throw error;if(!updated)throw new Error('Owner update policy ne save allow nahi kiya.');post.caption=captionValue;post.hashtags=extractPostHashtags(captionValue);post.comments_enabled=commentsEnabled;post.likes_count_visible=likesVisible;showPostMessage('Post update ho gayi.');if(currentView==='feed')loadPhotoFeed();else if(currentView==='explore')loadPhotoFeed(null,'explorePublicFeed');}catch(e){alert('Post edit save nahi hui: '+e.message);}finally{edit.disabled=false;}});menu.append(edit);
const visibility=document.createElement('button');visibility.type='button';visibility.className='post-visibility-action';visibility.textContent=post.is_hidden?'Unhide Post':'Hide Post';visibility.addEventListener('click',async()=>{menu.hidden=true;try{const {data:session}=await yunexSupabase.auth.getSession();const owner=session?.session?.user;if(!owner||owner.id!==post.user_id)throw new Error('Sirf post owner visibility badal sakta hai.');const {data:updated,error}=await yunexSupabase.from('abarox_posts').update({is_hidden:!post.is_hidden}).eq('id',post.id).eq('user_id',owner.id).select('id,is_hidden').maybeSingle();if(error)throw error;if(!updated)throw new Error('Supabase update policy ne request allow nahi ki.');post.is_hidden=!!updated.is_hidden;article.classList.toggle('post-is-hidden',post.is_hidden);visibility.textContent=post.is_hidden?'Unhide Post':'Hide Post';let mark=article.querySelector('.post-hidden-indicator');if(post.is_hidden&&!mark){mark=document.createElement('span');mark.className='post-hidden-indicator';mark.textContent='🔒 Hidden';head.append(mark);}else if(!post.is_hidden)mark?.remove();if(currentProfileAuthUser?.id===owner.id)await loadCurrentUserPhotoPosts(owner);showPostMessage(post.is_hidden?'Post hide ho gayi.':'Post unhide ho gayi.');}catch(e){alert('Post visibility update nahi hui: '+(e.message||e));}});menu.append(visibility);const del=document.createElement('button');del.type='button';del.className='post-delete-action';del.textContent='Delete Post';del.addEventListener('click',async()=>{menu.hidden=true;if(!confirm('Kya aap is post ko permanently delete karna chahte hain?'))return;del.disabled=true;del.textContent='Deleting…';try{const {data:current}=await yunexSupabase.auth.getSession();const owner=current?.session?.user;if(!owner||owner.id!==post.user_id)throw new Error('Sirf post owner apni post delete kar sakta hai.');const {data:deleted,error}=await yunexSupabase.from('abarox_posts').delete().eq('id',post.id).eq('user_id',owner.id).select('id').maybeSingle();if(error)throw error;if(!deleted)throw new Error('Post delete permission nahi mili. Supabase owner-delete SQL policy check karein.');article.remove();const paths=[post.image_path,post.original_image_path,post.music_path].filter(Boolean);if(paths.length){const {error:storageError}=await yunexSupabase.storage.from(POST_BUCKET).remove([...new Set(paths)]);if(storageError)console.warn('Post deleted but media cleanup failed:',storageError.message);}showPostMessage('Post successfully delete ho gayi.');}catch(error){alert('Post delete nahi hui: '+(error.message||error));del.disabled=false;del.textContent='Delete Post';}});menu.append(del);}
    if(isOwner&&post.is_hidden){const hiddenMark=document.createElement('span');hiddenMark.className='post-hidden-indicator';hiddenMark.textContent='🔒 Hidden';head.append(hiddenMark);article.classList.add('post-is-hidden');}
    head.append(menu);more.addEventListener('click',e=>{e.stopPropagation();document.querySelectorAll('.post-report-menu').forEach(x=>{if(x!==menu)x.hidden=true;});menu.hidden=!menu.hidden;});document.addEventListener('click',e=>{if(!head.contains(e.target))menu.hidden=true;});
    if(musicUrl){const audioWrap=document.createElement('div');audioWrap.className='post-music-player';const label=document.createElement('span');label.textContent='♫ '+(post.music_title||'Post music');const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=musicUrl;audioWrap.append(label,audio);article.append(audioWrap);}
    const commentPanel=document.createElement('section');commentPanel.className='post-comments';commentPanel.dataset.postComments=post.id;commentPanel.hidden=true;const commentHeading=document.createElement('b');commentHeading.className='comment-heading';commentHeading.textContent='Comments';const commentList=document.createElement('div');commentList.className='comment-list';commentList.textContent='Loading comments…';const composer=document.createElement('form');composer.className='comment-composer';const commentInput=document.createElement('input');commentInput.type='text';commentInput.maxLength=2000;commentInput.placeholder='Write a comment…';commentInput.required=true;const send=document.createElement('button');send.type='submit';send.textContent='Send';composer.append(commentInput,send);composer.addEventListener('submit',async event=>{event.preventDefault();if(post.comments_enabled===false)return;await submitPostComment(post,commentInput,composer.dataset.replyTo||null,commentList);});commentPanel.append(commentHeading,commentList,composer);comment.addEventListener('click',()=>openPostCommentSheet(post,commentPanel,article));if(post.comments_enabled===false){commentPanel.innerHTML='<p class="comments-disabled-note">Comments are turned off for this post.</p>';comment.disabled=true;}article.append(commentPanel);if(post.comments_enabled!==false)loadPostComments(post,commentList);return article;
  }

  async function togglePostLike(post, button) {
    const { data: sessionData } = await yunexSupabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) { showPostMessage('Like karne ke liye login karein.', true); return; }
    button.disabled = true;
    try {
      const { data: existing, error: findError } = await yunexSupabase.from('abarox_post_likes').select('post_id').eq('post_id', post.id).eq('user_id', user.id).maybeSingle();
      if (findError) throw findError;
      if (existing) {
        const { error } = await yunexSupabase.from('abarox_post_likes').delete().eq('post_id', post.id).eq('user_id', user.id);
        if (error) throw error;
      } else {
        const { error } = await yunexSupabase.from('abarox_post_likes').insert({ post_id: post.id, user_id: user.id });
        if (error) throw error;
        for (const tag of (post.hashtags || [])) {
          const { data: interest } = await yunexSupabase.from('abarox_hashtag_interests').select('score').eq('user_id', user.id).eq('hashtag', tag).maybeSingle();
          const nextScore = Number(interest?.score || 0) + 1;
          await yunexSupabase.from('abarox_hashtag_interests').upsert({ user_id: user.id, hashtag: tag, score: nextScore, updated_at: new Date().toISOString() }, { onConflict: 'user_id,hashtag' });
        }
      }
      await loadPhotoFeed();
    } catch (error) {
      console.warn('Post like update failed:', error);
      button.disabled = false;
      showPostMessage(error?.message || 'Like update nahi ho saka.', true);
    }
  }

  async function loadPostComments(post, box) {
    if(!box||!yunexSupabase)return;
    try{
      const {data:comments,error}=await yunexSupabase.from('abarox_post_comments').select('id,post_id,user_id,parent_comment_id,body,created_at').eq('post_id',post.id).order('created_at',{ascending:true}).limit(100);
      if(error)throw error;
      const rows=comments||[];const heading=box.parentElement?.querySelector('.comment-heading');if(heading)heading.textContent=`Comments (${rows.length})`;if(!rows.length){box.textContent='No comments yet. Be the first to comment.';return;}
      const ids=[...new Set(rows.map(x=>x.user_id))];const [{data:profiles},{data:likes},{data:sessionData}]=await Promise.all([
        yunexSupabase.from('profiles').select('id,full_name,username').in('id',ids),
        yunexSupabase.from('abarox_comment_likes').select('comment_id,user_id').in('comment_id',rows.map(x=>x.id)),
        yunexSupabase.auth.getSession()
      ]);
      const me=sessionData?.session?.user?.id;const profileMap=new Map((profiles||[]).map(x=>[x.id,x]));const likeRows=likes||[];
      box.replaceChildren();
      const roots=rows.filter(x=>!x.parent_comment_id);const byParent=new Map();rows.filter(x=>x.parent_comment_id).forEach(x=>{if(!byParent.has(x.parent_comment_id))byParent.set(x.parent_comment_id,[]);byParent.get(x.parent_comment_id).push(x);});
      const renderOne=(item,depth=0)=>{
        const row=document.createElement('div');row.className='comment-row'+(depth?' comment-reply':'');
        const p=profileMap.get(item.user_id);const title=document.createElement('b');title.textContent=p?.full_name||'ABAROX User';
        const body=document.createElement('p');body.textContent=item.body;
        const actions=document.createElement('div');actions.className='comment-actions';
        const like=document.createElement('button');like.type='button';const liked=likeRows.some(x=>x.comment_id===item.id&&x.user_id===me);const count=likeRows.filter(x=>x.comment_id===item.id).length;like.textContent=`${liked?'♥':'♡'} ${count}`;like.addEventListener('click',async()=>{like.disabled=true;try{if(liked){const {error}=await yunexSupabase.from('abarox_comment_likes').delete().eq('comment_id',item.id).eq('user_id',me);if(error)throw error;}else{const {error}=await yunexSupabase.from('abarox_comment_likes').insert({comment_id:item.id,user_id:me});if(error)throw error;}await loadPostComments(post,box);}catch(e){alert(e.message);like.disabled=false;}});
        const reply=document.createElement('button');reply.type='button';reply.textContent='Reply';reply.addEventListener('click',()=>{const form=box.parentElement.querySelector('.comment-composer');if(form){form.dataset.replyTo=item.id;const input=form.querySelector('input');input.placeholder=`Reply to ${p?.full_name||'user'}…`;input.focus();}});
        actions.append(like,reply);
        if(item.user_id===me){const del=document.createElement('button');del.type='button';del.textContent='Delete';del.addEventListener('click',async()=>{if(!confirm('Delete this comment?'))return;const {error}=await yunexSupabase.from('abarox_post_comments').delete().eq('id',item.id);if(error)alert(error.message);else loadPostComments(post,box);});actions.append(del);}else{const report=document.createElement('button');report.type='button';report.textContent='Report';report.addEventListener('click',async()=>{const reason=prompt('Report reason (harassment, spam, inappropriate, other):','inappropriate');if(!reason)return;const {data:auth}=await yunexSupabase.auth.getSession();const {error}=await yunexSupabase.from('abarox_comment_reports').insert({comment_id:item.id,reporter_id:auth.session.user.id,reason:reason.slice(0,80)});if(error)alert(error.message);else alert('Report submitted to ABAROX safety team.');});actions.append(report);}
        row.append(title,body,actions);box.append(row);(byParent.get(item.id)||[]).forEach(child=>renderOne(child,depth+1));
      };
      roots.forEach(x=>renderOne(x));
    }catch(error){console.warn('Comments unavailable:',error.message);box.textContent='Comments unavailable. Apply the Photo Posts database update first.';}
  }

  async function submitPostComment(post,input,replyTo,box){
    if(post.comments_enabled===false)return;const body=input.value.trim();if(!body)return;
    const {data:sessionData}=await yunexSupabase.auth.getSession();const user=sessionData?.session?.user;if(!user){showPostMessage('Comment karne ke liye login karein.',true);return;}
    const {error}=await yunexSupabase.from('abarox_post_comments').insert({post_id:post.id,user_id:user.id,parent_comment_id:replyTo,body});
    if(error){showPostMessage(error.message,true);return;}
    input.value='';const form=input.closest('form');if(form){form.dataset.replyTo='';input.placeholder='Write a comment…';}
    await loadPostComments(post,box);
  }

  const recordedPostViews=new Set();let postViewObserver=null;const pendingPostViewTimers=new Map();
  function observePostViews(container,userId){
    if(postViewObserver)postViewObserver.disconnect();pendingPostViewTimers.forEach(timer=>clearTimeout(timer));pendingPostViewTimers.clear();
    if(!('IntersectionObserver'in window))return;
    postViewObserver=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const postId=entry.target.dataset.postId;if(!postId||recordedPostViews.has(postId))return;
      if(entry.isIntersecting&&entry.intersectionRatio>=.65&&!pendingPostViewTimers.has(postId)){
        const timer=setTimeout(()=>{pendingPostViewTimers.delete(postId);if(recordedPostViews.has(postId))return;recordedPostViews.add(postId);yunexSupabase.from('abarox_post_views').insert({post_id:postId,viewer_id:userId}).then(({error})=>{if(error&&error.code!=='23505')console.warn('Post view not recorded:',error.message);});},2000);pendingPostViewTimers.set(postId,timer);
      }else if(!entry.isIntersecting||entry.intersectionRatio<.65){const timer=pendingPostViewTimers.get(postId);if(timer)clearTimeout(timer);pendingPostViewTimers.delete(postId);}
    }),{root:container,threshold:[.65]});
    container.querySelectorAll('.real-post-card').forEach(card=>postViewObserver.observe(card));
  }

  let postFeedRealtimeChannel=null;
  function subscribePhotoFeedRealtime(userId){
    if(!yunexSupabase||!userId)return;
    if(postFeedRealtimeChannel)yunexSupabase.removeChannel(postFeedRealtimeChannel);
    postFeedRealtimeChannel=yunexSupabase.channel('abarox-photo-feed-'+userId)
      .on('postgres_changes',{event:'*',schema:'public',table:'abarox_posts'},()=>loadPhotoFeed())
      .on('postgres_changes',{event:'*',schema:'public',table:'abarox_post_likes'},()=>loadPhotoFeed())
      .on('postgres_changes',{event:'*',schema:'public',table:'abarox_post_comments'},()=>loadPhotoFeed())
      .subscribe();
  }

  let exploreGridColumns = 3;
  let exploreScrollSnapshot = 0;
  let exploreDetailOverlay = null;
  let explorePostOpenToken = 0;
  function applyExploreGridColumns() {
    document.querySelectorAll('#explorePublicFeed .explore-media-grid,#hashtagExploreFeed .explore-media-grid').forEach(grid => grid.style.setProperty('--explore-columns', String(exploreGridColumns)));
  }
  function ensureExploreDetailOverlay() {
    if (exploreDetailOverlay) return exploreDetailOverlay;
    const overlay=document.createElement('div');overlay.id='explorePostDetail';overlay.className='explore-post-detail';overlay.hidden=true;
    const panel=document.createElement('section');panel.className='explore-post-detail-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    const bar=document.createElement('header');bar.className='explore-post-detail-bar';const title=document.createElement('b');title.textContent='Post';const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Back to Explore');
    const content=document.createElement('div');content.className='explore-post-detail-content';bar.append(title,close);panel.append(bar,content);overlay.append(panel);document.body.append(overlay);
    const restore=()=>{explorePostOpenToken++;overlay.hidden=true;document.body.classList.remove('abarox-post-overlay-open');content.replaceChildren();const view=document.getElementById('explore');if(view)view.scrollTop=exploreScrollSnapshot;};
    // Close the detail in-place. Going back through history could reopen an
    // older post-detail entry, making the X appear to cycle through posts.
    const requestClose=()=>{restore();history.replaceState({...history.state,abaroxExplorePost:false},'',location.href);};
    close.addEventListener('click',requestClose);overlay.addEventListener('click',e=>{if(e.target===overlay)requestClose();});
    overlay._restore=restore;overlay._requestClose=requestClose;exploreDetailOverlay=overlay;return overlay;
  }
  async function openExplorePost(post, profile, imageUrl) {
    if(!post?.id||!yunexSupabase)return;
    const token=++explorePostOpenToken;
    const view=document.getElementById('explore');exploreScrollSnapshot=view?.scrollTop||0;
    const overlay=ensureExploreDetailOverlay(),content=overlay.querySelector('.explore-post-detail-content');
    if(overlay.hidden){history.pushState({...history.state,abaroxExplorePost:true},'',location.href);}
    overlay.hidden=false;document.body.classList.add('abarox-post-overlay-open');
    content.replaceChildren();const loading=document.createElement('p');loading.className='notice';loading.textContent='Post load ho rahi hai…';content.append(loading);
    try{
      const {data:sessionData}=await yunexSupabase.auth.getSession();if(token!==explorePostOpenToken)return;
      const user=sessionData?.session?.user;
      // Re-fetch the exact tapped row so a stale grid thumbnail/profile cannot
      // leak into the detail view when posts are opened quickly one after another.
      const [{data:selected,error:selectedError},{data:latestProfile,error:profileError}]=await Promise.all([
        yunexSupabase.from('abarox_posts').select('*').eq('id',post.id).eq('user_id',post.user_id).maybeSingle(),
        yunexSupabase.from('profiles').select('*').eq('id',post.user_id).maybeSingle()
      ]);
      if(token!==explorePostOpenToken)return;
      if(selectedError)throw selectedError;if(profileError)throw profileError;
      if(!selected?.image_path)throw new Error('Selected post is unavailable.');
      const owner=!!user&&user.id===selected.user_id;
      const [{data:likes,error:likesError},{data:mine,error:mineError},{data:stars,error:starsError}]=await Promise.all([
        yunexSupabase.from('abarox_post_likes').select('post_id').eq('post_id',selected.id),
        user?yunexSupabase.from('abarox_post_likes').select('post_id').eq('post_id',selected.id).eq('user_id',user.id):Promise.resolve({data:[],error:null}),
        user?yunexSupabase.from('abarox_starred_posts').select('post_id').eq('post_id',selected.id).eq('user_id',user.id):Promise.resolve({data:[],error:null})
      ]);
      if(token!==explorePostOpenToken)return;
      if(likesError)throw likesError;if(mineError)throw mineError;if(starsError)throw starsError;
      const exactImageUrl=await getSignedPostPhoto(selected.image_path);
      const musicUrl=selected.music_path?await getSignedPostPhoto(selected.music_path).catch(()=>null):null;
      if(token!==explorePostOpenToken)return;
      const card=createPostCard(selected,latestProfile||profile||{full_name:'ABAROX User',username:'user'},exactImageUrl,(mine||[]).length>0,(likes||[]).length,musicUrl,(stars||[]).length>0,owner);
      content.replaceChildren(card);content.scrollTop=0;
    }catch(e){if(token===explorePostOpenToken){content.replaceChildren();const error=document.createElement('p');error.className='notice';error.textContent='Post open nahi ho paayi: '+String(e.message||e);content.append(error);}}
  }

  async function renderExploreGrid(container, posts, profileMap, likeCounts = new Map(), ranked = false) {
    if(ranked&&posts.length){try{const ids=posts.map(p=>p.id);const [{data:views,error:viewError},{data:shares,error:shareError}]=await Promise.all([yunexSupabase.from('abarox_post_views').select('post_id').in('post_id',ids),yunexSupabase.from('abarox_post_shares').select('post_id').in('post_id',ids)]);if(viewError)throw viewError;if(shareError)throw shareError;const viewCounts=new Map(),shareCounts=new Map();(views||[]).forEach(row=>viewCounts.set(row.post_id,(viewCounts.get(row.post_id)||0)+1));(shares||[]).forEach(row=>shareCounts.set(row.post_id,(shareCounts.get(row.post_id)||0)+1));posts=[...posts].sort((a,b)=>((likeCounts.get(b.id)||0)+(viewCounts.get(b.id)||0)+(shareCounts.get(b.id)||0))-((likeCounts.get(a.id)||0)+(viewCounts.get(a.id)||0)+(shareCounts.get(a.id)||0)));}catch(e){console.warn('Hashtag popularity ranking unavailable:',e.message);}}
    const grid=document.createElement('div');grid.className='explore-media-grid';grid.style.setProperty('--explore-columns',String(exploreGridColumns));
    const items=await Promise.all(posts.map(async post=>{try{return {post,url:await getSignedPostPhoto(post.image_path)};}catch(error){console.warn('Explore media unavailable:',post.id,error.message);return null;}}));
    const tiles=[];
    items.filter(Boolean).forEach(({post,url})=>{
      const tile=document.createElement('button');tile.type='button';tile.className='explore-media-tile';tile.setAttribute('aria-label','Open post');
      const img=document.createElement('img');img.src=url;img.alt='Explore post';img.loading='lazy';img.decoding='async';img.addEventListener('load',()=>{if(img.naturalWidth&&img.naturalHeight)tile.style.setProperty('--media-ratio',`${img.naturalWidth}/${img.naturalHeight}`);},{once:true});
      tile.append(img);tile.addEventListener('click',()=>openExplorePost(post,profileMap.get(post.user_id),url));tiles.push(tile);
    });
    grid.replaceChildren(...tiles);container.replaceChildren(grid);applyExploreGridColumns();
    if(!tiles.length)container.innerHTML='<p class="notice">Abhi koi public photo post nahi hai.</p>';
  }
  function initExplorePinchGrid() {
    const explore=document.getElementById('explore');if(!explore||explore.dataset.pinchReady)return;explore.dataset.pinchReady='1';
    let startDistance=0,active=false;
    const distance=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
    explore.addEventListener('touchstart',e=>{
      if(e.touches.length===2&&e.target.closest('.explore-media-grid')){active=true;startDistance=distance(e.touches);}
    },{passive:true});
    explore.addEventListener('touchmove',e=>{
      if(!active||e.touches.length!==2)return;
      // Keep the browser from treating this Explore-only gesture as page zoom.
      if(e.cancelable)e.preventDefault();
      const currentDistance=distance(e.touches),delta=currentDistance-startDistance;
      if(Math.abs(delta)<44)return;
      const direction=delta>0?1:-1; // spread fingers = 4/5 columns; pinch together = back to 3.
      const next=Math.max(3,Math.min(5,exploreGridColumns+direction));
      if(next!==exploreGridColumns){exploreGridColumns=next;applyExploreGridColumns();}
      startDistance=currentDistance;
    },{passive:false});
    const endGesture=()=>{active=false;startDistance=0;};
    ['touchend','touchcancel'].forEach(type=>explore.addEventListener(type,endGesture,{passive:true}));
  }

  async function loadPhotoFeed(hashtag = null, targetId = 'realPostFeed') {
    const container = document.getElementById(targetId);
    if (!container || !yunexSupabase) return;
    const { data: sessionData } = await yunexSupabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) { container.innerHTML = '<p class="notice">Login karke ABAROX community posts dekhein.</p>'; return; }
    container.innerHTML = '<p class="notice">Posts load ho rahi hain…</p>';
    try {
      let query = yunexSupabase.from('abarox_posts').select('id,user_id,image_path,original_image_path,music_path,music_title,music_duration,caption,hashtags,category,comments_enabled,likes_count_visible,is_hidden,created_at').order('created_at', { ascending: false }).limit(40);
      if (hashtag) query = query.contains('hashtags', [hashtag]);
      const { data: posts, error } = await query;
      if (error) throw error;
      const visiblePosts = (posts || []).filter(post => post.is_hidden !== true);
      if (!visiblePosts.length) { container.innerHTML = `<p class="notice">${hashtag ? `#${hashtag} ke liye abhi koi post nahi hai.` : 'Abhi koi photo post nahi hai. Pehli photo share karein!'}</p>`; return; }
      const uniqueVisiblePosts = [...new Map(visiblePosts.filter(post => post?.id).map(post => [String(post.id), post])).values()];
      const ids = [...new Set(uniqueVisiblePosts.map(post => post.user_id))];
      const postIds = uniqueVisiblePosts.map(post => post.id);
      const isHomeFeed = targetId === 'realPostFeed';
      const [{ data: profiles }, { data: likes }, { data: myLikes }, { data: interests }, { data: myStars }] = await Promise.all([
        yunexSupabase.from('profiles').select('id,full_name,username,avatar_path,is_private,yunex_id').in('id', ids),
        yunexSupabase.from('abarox_post_likes').select('post_id').in('post_id', postIds),
        yunexSupabase.from('abarox_post_likes').select('post_id').eq('user_id', user.id).in('post_id', postIds),
        isHomeFeed ? yunexSupabase.from('abarox_hashtag_interests').select('hashtag,score').eq('user_id', user.id) : Promise.resolve({data:[],error:null}),
        yunexSupabase.from('abarox_starred_posts').select('post_id').eq('user_id', user.id).in('post_id', postIds)
      ]);
      const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]));
      const counts = new Map(); (likes || []).forEach(row => counts.set(row.post_id, (counts.get(row.post_id) || 0) + 1));
      const mine = new Set((myLikes || []).map(row => row.post_id));
      const myStarSet = new Set((myStars || []).map(row => row.post_id));
      const interestMap = new Map((interests || []).map(item => [String(item.hashtag).toLowerCase(), Number(item.score) || 0]));
      let notInterestedIds=new Set(), mutedInterestTags=new Set();
      if(isHomeFeed){try{const {data:muted,error:mutedError}=await yunexSupabase.from('abarox_post_not_interested').select('post_id,hashtags').eq('user_id',user.id);if(mutedError)throw mutedError;(muted||[]).forEach(row=>{notInterestedIds.add(row.post_id);(row.hashtags||[]).forEach(tag=>mutedInterestTags.add(String(tag).toLowerCase()));});}catch(e){console.warn('Not Interested preferences unavailable; apply SQL migration:',e.message);}}
      if(isHomeFeed&&notInterestedIds.size)uniqueVisiblePosts.splice(0,uniqueVisiblePosts.length,...uniqueVisiblePosts.filter(post=>!notInterestedIds.has(post.id)));
      if (targetId === 'explorePublicFeed' || targetId === 'hashtagExploreFeed') { await renderExploreGrid(container, uniqueVisiblePosts, profileMap, counts, targetId === 'hashtagExploreFeed'); initExplorePinchGrid(); return; }
      // Mix personalized hashtag matches with newest posts; freshness remains the default order.
      let orderedPosts = uniqueVisiblePosts;
      if (isHomeFeed && !hashtag && interestMap.size) {
        const ranked = uniqueVisiblePosts.map((post, index) => ({ post, index, score: (post.hashtags || []).reduce((sum, tag) => sum + (mutedInterestTags.has(String(tag).toLowerCase()) ? 0 : (interestMap.get(String(tag).toLowerCase()) || 0)), 0) }))
          .filter(item => item.score > 0 && item.post.user_id !== user.id && !mine.has(item.post.id)).sort((a,b) => b.score - a.score || a.index - b.index);
        const recommendations = []; const seenCreators = new Set();
        ranked.forEach(item => { if (!seenCreators.has(item.post.user_id)) { recommendations.push(item.post); seenCreators.add(item.post.user_id); } });
        const recSet = new Set(recommendations.map(post => post.id));
        const latest = uniqueVisiblePosts.filter(post => !recSet.has(post.id));
        orderedPosts = [];
        let ri = 0, li = 0;
        while (ri < recommendations.length || li < latest.length) {
          for (let n = 0; n < 2 && ri < recommendations.length; n++) orderedPosts.push(recommendations[ri++]);
          if (li < latest.length) orderedPosts.push(latest[li++]);
          if (!recommendations.length && li < latest.length) orderedPosts.push(latest[li++]);
        }
      }
      // Resolve media independently so one failed signed URL cannot blank the whole feed.
      const cards = await Promise.all(orderedPosts.map(async post => {
        let url = null, musicUrl = null, mediaError = null;
        try { url = await getSignedPostPhoto(post.image_path); } catch (error) { mediaError = error; console.warn('ABAROX post image URL failed', { postId: post.id, code: error?.code, message: error?.message }); }
        if (post.music_path) { try { musicUrl = await getSignedPostPhoto(post.music_path); } catch (error) { console.warn('ABAROX post music URL failed', { postId: post.id, message: error?.message }); } }
        return { post, url, musicUrl, mediaError };
      }));
      const renderedCards = cards.map(({post,url,musicUrl,mediaError}) => {
        if (url) return createPostCard(post, profileMap.get(post.user_id), url, mine.has(post.id), counts.get(post.id) || 0, musicUrl, myStarSet.has(post.id), post.user_id===user.id);
        const failed = document.createElement('article'); failed.className='post panel real-post-card post-media-unavailable'; failed.dataset.postId=post.id;
        const label=document.createElement('p'); label.textContent='This photo is temporarily unavailable.';
        const detail=document.createElement('small'); detail.textContent=mediaError?.message || 'Storage permission or signed URL failed.'; failed.append(label,detail); return failed;
      });
      container.replaceChildren(...renderedCards);
      observePostViews(container, user.id);
      const status = document.getElementById('feedStatus'); if (status && targetId === 'realPostFeed') status.textContent = hashtag ? `#${hashtag}` : '● LATEST + FOR YOU';
    } catch (error) {
      console.error('ABAROX feed load failed:', error);
      container.innerHTML = '<p class="notice">Posts load nahi ho paayi. Storage aur posts policies check karein.</p>';
    }
  }

  let hashtagSuggestionCache=null;
  async function refreshHashtagSuggestions(prefix=''){
    const box=document.getElementById('hashtagSuggestions');if(!box)return;
    const term=String(prefix||'').toLowerCase();if(!term){box.replaceChildren();box.hidden=true;return;}
    box.hidden=false;box.replaceChildren();
    try{
      if(!hashtagSuggestionCache){const {data,error}=await yunexSupabase.from('abarox_posts').select('hashtags,is_hidden').order('created_at',{ascending:false}).limit(80);if(error)throw error;const counts=new Map();(data||[]).filter(row=>row.is_hidden!==true).forEach(row=>(row.hashtags||[]).forEach(tag=>{const clean=String(tag).replace(/^#/,'').toLowerCase();if(clean)counts.set(clean,(counts.get(clean)||0)+1);}));hashtagSuggestionCache=[...counts.entries()].sort((a,b)=>b[1]-a[1]);}
      const tags=hashtagSuggestionCache.filter(([tag])=>tag.startsWith(term)).slice(0,7);if(!tags.length){box.hidden=true;return;}
      tags.forEach(([tag])=>{const b=document.createElement('button');b.type='button';b.textContent='#'+tag;b.addEventListener('click',()=>{const input=document.getElementById('captionInput');if(!input)return;const pos=input.selectionStart??input.value.length;const before=input.value.slice(0,pos),after=input.value.slice(input.selectionEnd??pos);const replaced=before.replace(/#[\p{L}\p{N}_]*$/u,'#'+tag+' ');input.value=replaced+after;input.focus();input.setSelectionRange(replaced.length,replaced.length);box.hidden=true;box.replaceChildren();});box.append(b);});
    }catch(e){box.hidden=true;console.warn('Hashtag suggestions unavailable:',e.message);}
  }
  const captionField=document.getElementById('captionInput');
  captionField?.addEventListener('input',()=>{const before=captionField.value.slice(0,captionField.selectionStart??captionField.value.length);const match=before.match(/(?:^|\s)#([\p{L}\p{N}_]*)$/u);refreshHashtagSuggestions(match?match[1]:'');});
  captionField?.addEventListener('blur',()=>setTimeout(()=>{const box=document.getElementById('hashtagSuggestions');if(box)box.hidden=true;},180));
  document.getElementById('hashtagExploreButton')?.addEventListener('click',()=>{const input=document.getElementById('hashtagExploreSearch');const tag=(input?.value||'').trim().replace(/^#/,'').toLowerCase();if(!tag)return alert('Hashtag type karein.');openHashtagExplore(tag);});
  document.getElementById('hashtagExploreSearch')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('hashtagExploreButton')?.click();}});

  let currentProfilePostsLoadToken = 0;
  async function loadCurrentUserPhotoPosts(user) {
    const grid = document.getElementById('founderPostGrid');
    const empty = document.getElementById('founderEmptyState');
    if (!grid || !user || !yunexSupabase) return;
    const token = ++currentProfilePostsLoadToken;
    try {
      const { data: posts, error } = await yunexSupabase.from('abarox_posts')
        .select('id,user_id,image_path,caption,hashtags,is_hidden,created_at')
        .eq('user_id', user.id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      // A post is identified by its database id; duplicate rows returned by a
      // stale/retried request must never create duplicate grid tiles.
      const uniquePosts = [...new Map((posts || []).filter(p => p?.id && p?.image_path).map(p => [String(p.id), p])).values()];
      const cards = await Promise.all(uniquePosts.map(async post => {
        try { return { post, url: await getSignedPostPhoto(post.image_path) }; }
        catch (e) { console.warn('Profile post image unavailable:', e.message); return null; }
      }));
      if (token !== currentProfilePostsLoadToken) return;
      const nodes = cards.filter(x => x?.url).map(({post,url}) => {
        const tile = document.createElement('button'); tile.type='button'; tile.className='profile-post-tile';
        tile.dataset.postId=String(post.id); tile.setAttribute('aria-label', post.caption || 'Open photo post');
        const img=document.createElement('img'); img.src=url; img.alt=post.caption || 'My ABAROX post'; img.loading='lazy'; img.decoding='async';
        tile.append(img); if (post.is_hidden) { const lock=document.createElement('span'); lock.className='hidden-post-mark'; lock.textContent='🔒 Hidden'; tile.append(lock); } let longPressTriggered=false;tile.addEventListener('click',()=>{if(longPressTriggered){longPressTriggered=false;return;}openProfilePost(post);}); tile.addEventListener('contextmenu',e=>{e.preventDefault();}); let holdTimer=null; tile.addEventListener('pointerdown',()=>{holdTimer=window.setTimeout(()=>{longPressTriggered=true;showProfilePostVisibilityAction(post,tile);},520);}); ['pointerup','pointerleave','pointercancel'].forEach(type=>tile.addEventListener(type,()=>{if(holdTimer)clearTimeout(holdTimer);holdTimer=null;})); return tile;
      });
      grid.replaceChildren(...nodes);
      if (empty) empty.hidden = nodes.length > 0;
      const stat = document.querySelector('#profile .founder-stats b'); if (stat) stat.textContent = String(uniquePosts.length);
    } catch (error) { console.warn('Could not load profile posts:', error.message); }
  }
  let profilePostViewToken = 0;
  async function openProfilePost(post) {
    if (!post?.id || !yunexSupabase) return;
    const token=++profilePostViewToken;
    let overlay=document.getElementById('profilePostViewOverlay');
    if(!overlay){
      overlay=document.createElement('div');overlay.id='profilePostViewOverlay';overlay.className='profile-post-view-overlay';overlay.hidden=true;
      const panel=document.createElement('section');panel.className='profile-post-view-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
      const header=document.createElement('header');header.className='profile-post-view-header';const heading=document.createElement('b');heading.textContent='Post';const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close post');close.addEventListener('click',()=>{overlay.hidden=true;document.body.classList.remove('abarox-post-overlay-open');history.replaceState({...history.state,abaroxProfilePost:false},'',location.href);});
      header.append(heading,close);
      const feed=document.createElement('div');feed.id='profilePostViewFeed';feed.className='profile-post-view-feed';panel.append(header,feed);overlay.append(panel);document.body.append(overlay);
      overlay.addEventListener('click',e=>{if(e.target===overlay){overlay.hidden=true;document.body.classList.remove('abarox-post-overlay-open');history.replaceState({...history.state,abaroxProfilePost:false},'',location.href);}});
    }
    const feed=overlay.querySelector('#profilePostViewFeed');
    if(overlay.hidden)history.pushState({...history.state,abaroxProfilePost:true},'',location.href);
    overlay.hidden=false;document.body.classList.add('abarox-post-overlay-open');
    feed.scrollTop=0;
    feed.innerHTML='<p class="notice">Post load ho rahi hai…</p>';
    try{
      const {data:session}=await yunexSupabase.auth.getSession();const viewer=session?.session?.user;
      // Open only the tapped post. Loading the whole profile feed caused adjacent
      // photos to remain visible around the selected post in the detail view.
      const [{data:selected,error:selectedError},{data:profile,error:profileError}]=await Promise.all([
        yunexSupabase.from('abarox_posts').select('*').eq('id',post.id).eq('user_id',post.user_id).maybeSingle(),
        yunexSupabase.from('profiles').select('*').eq('id',post.user_id).maybeSingle()
      ]);
      if(token!==profilePostViewToken)return;
      if(selectedError)throw selectedError;if(profileError)throw profileError;
      if(!selected?.image_path)throw new Error('Selected post is unavailable.');
      const owner=!!viewer&&viewer.id===selected.user_id;
      const [{data:likes,error:likesError},{data:mine,error:mineError},{data:stars,error:starsError}]=await Promise.all([
        yunexSupabase.from('abarox_post_likes').select('post_id').eq('post_id',selected.id),
        viewer?yunexSupabase.from('abarox_post_likes').select('post_id').eq('post_id',selected.id).eq('user_id',viewer.id):Promise.resolve({data:[],error:null}),
        viewer?yunexSupabase.from('abarox_starred_posts').select('post_id').eq('post_id',selected.id).eq('user_id',viewer.id):Promise.resolve({data:[],error:null})
      ]);
      if(token!==profilePostViewToken)return;
      if(likesError)throw likesError;if(mineError)throw mineError;if(starsError)throw starsError;
      const imageUrl=await getSignedPostPhoto(selected.image_path);
      const musicUrl=selected.music_path?await getSignedPostPhoto(selected.music_path).catch(()=>null):null;
      if(token!==profilePostViewToken)return;
      const card=createPostCard(selected,profile||{full_name:'ABAROX User',username:'user'},imageUrl,(mine||[]).length>0,(likes||[]).length,musicUrl,(stars||[]).length>0,owner);
      feed.replaceChildren(card);
      feed.scrollTop=0;
    }catch(e){if(token===profilePostViewToken)feed.innerHTML='<p class="notice">Post view load nahi ho paaya: '+String(e.message||e)+'</p>';}
  }

  async function showProfilePostVisibilityAction(post,tile){
    if(!post?.id||!yunexSupabase)return;const {data:session}=await yunexSupabase.auth.getSession();const user=session?.session?.user;
    if(!user||user.id!==post.user_id)return;
    const action=post.is_hidden?'Unhide Post':'Hide Post';if(!confirm(`${action}? ${post.is_hidden?'Post dobara normal visibility me aa jayegi.':'Post delete nahi hogi; sirf aapko dikhegi.'}`))return;
    try{const {data,error}=await yunexSupabase.from('abarox_posts').update({is_hidden:!post.is_hidden}).eq('id',post.id).eq('user_id',user.id).select('id,is_hidden').maybeSingle();if(error)throw error;if(!data)throw new Error('Supabase update policy ne request allow nahi ki.');post.is_hidden=!!data.is_hidden;
      if(tile){let mark=tile.querySelector('.hidden-post-mark');if(post.is_hidden){if(!mark){mark=document.createElement('span');mark.className='hidden-post-mark';tile.append(mark);}mark.textContent='🔒 Hidden';}else mark?.remove();}
      await loadCurrentUserPhotoPosts(user);showPostMessage(post.is_hidden?'Post hide ho gayi.':'Post unhide ho gayi.');
    }catch(e){alert('Post visibility update nahi hui: '+(e.message||e));}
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
    if (user) { loadPhotoFeed(); loadCurrentUserPhotoPosts(user); subscribePhotoFeedRealtime(user.id); }
    else { if(postFeedRealtimeChannel&&yunexSupabase)yunexSupabase.removeChannel(postFeedRealtimeChannel);postFeedRealtimeChannel=null;const feed = document.getElementById('realPostFeed'); if (feed) feed.innerHTML = '<p class="notice">Login karke ABAROX community posts dekhein.</p>'; }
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
        const genderSave=await yunexSupabase.rpc('abarox_set_hug_gender',{p_gender:gender.value});
        if(genderSave.error)console.warn('Private Hug preference not saved:',genderSave.error.message);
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
    if (stats[0]) stats[0].textContent = '…'; // Replaced by the privacy-filtered posts query below.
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

  let searchedProfilePostsLoadToken=0;
  async function loadSearchedProfilePosts(profile){
    const token=++searchedProfilePostsLoadToken;const grid=document.getElementById('demoPostGrid'),empty=document.getElementById('demoPostEmpty');if(!grid||!yunexSupabase)return;
    grid.replaceChildren();if(profile?.is_private&&!profile?.abarox_id){if(empty){empty.hidden=false;const text=document.getElementById('demoEmptyText');if(text)text.textContent='Private account. Accepted followers can view posts.';}const stat=document.querySelector('#demoProfile .demo-profile-stats b');if(stat)stat.textContent='—';return;}
    try{const {data:posts,error}=await yunexSupabase.from('abarox_posts').select('id,user_id,image_path,caption,is_hidden,created_at').eq('user_id',profile.profile_id).order('created_at',{ascending:false}).limit(60);if(error)throw error;const rows=[...new Map((posts||[]).filter(p=>p?.id&&p?.image_path).map(p=>[String(p.id),p])).values()];const stat=document.querySelector('#demoProfile .demo-profile-stats b');if(stat)stat.textContent=String(rows.length);if(empty){empty.hidden=rows.length>0;const text=document.getElementById('demoEmptyText');if(text)text.textContent=rows.length?'':'No photo posts yet.';}if(!rows.length)return;
      const tiles=await Promise.all(rows.map(async post=>{const url=await getSignedPostPhoto(post.image_path);const tile=document.createElement('button');tile.type='button';tile.className='profile-post-tile';tile.dataset.postId=String(post.id);const img=document.createElement('img');img.src=url;img.alt=post.caption||'ABAROX photo post';img.loading='lazy';tile.append(img);tile.addEventListener('click',()=>openProfilePost(post));return tile;}));if(token===searchedProfilePostsLoadToken)grid.replaceChildren(...tiles);
    }catch(error){console.warn('Searched profile posts unavailable:',error.message);if(empty){empty.hidden=false;const text=document.getElementById('demoEmptyText');if(text)text.textContent='Posts could not be loaded. Check account access and database update.';}}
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

    if (nameEl) { nameEl.textContent = name; nameEl.classList.toggle('abarox-founder-name', profile.profile_id === FOUNDER_AUTH_ID); }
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
    await loadSearchedProfilePosts(profile);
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
    if (/^#[\p{L}\p{N}_]{2,40}$/u.test(rawTerm)) {
      exploreResults.replaceChildren(); openHashtagExplore(rawTerm.slice(1)); return;
    }
    const term = rawTerm.replace(/^@/, '');
    if (term.length < 2) { exploreResults.replaceChildren(); return; }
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
        const profileIds=[...new Set(data.map(p=>p.profile_id||p.id).filter(Boolean))];
        const postCountByUser=new Map();
        if(profileIds.length){
          const {data:postRows,error:postCountError}=await yunexSupabase.from('abarox_posts').select('user_id').in('user_id',profileIds);
          if(postCountError)console.warn('Explore profile post counts unavailable:',postCountError.message);
          (postRows||[]).forEach(row=>postCountByUser.set(row.user_id,(postCountByUser.get(row.user_id)||0)+1));
        }
        data.forEach(profile => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'explore-result-item';
          item.setAttribute('aria-label', `Open ${profile.full_name || 'user'} profile`);
          const name = document.createElement('b'); name.textContent = profile.full_name || 'ABAROX User';
          if(profile.id===FOUNDER_AUTH_ID||profile.profile_id===FOUNDER_AUTH_ID){name.classList.add('abarox-founder-name');const crown=document.createElement('span');crown.className='post-founder-crown founder-crown-mark';crown.innerHTML='<svg viewBox="0 0 36 28" aria-hidden="true" focusable="false"><path d="M4 9 11 13 18 3 25 13 32 9 29 23H7Z" fill="#c88b18" stroke="#70470b" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 9 11 13 18 3 18 23H7Z" fill="#f7d66e" opacity=".72"/><path d="M18 3 25 13 32 9 29 23H18Z" fill="#9a6410" opacity=".55"/><path d="M11 13 18 3 18 23H7Z" fill="#ffedaa" opacity=".32"/><path d="M18 3 25 13 18 23Z" fill="#eab43e" opacity=".7"/><path d="M7 19H29L28 24H8Z" fill="#f2c34e" stroke="#87550d" stroke-width=".9"/><path d="M9 21H27" stroke="#fff0b6" stroke-width="1.1" stroke-linecap="round"/><circle cx="11" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="18" cy="4.2" r="1.8" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="25" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/></svg>';crown.title='ABAROX Founder';crown.setAttribute('aria-label','ABAROX Founder');name.append(crown);}
          const username = document.createElement('span');
          username.textContent = profile.is_private && !profile.abarox_id ? 'Private account' : '@' + (profile.username || '');
          const id = document.createElement('small');
          id.textContent = profile.abarox_id || '';
          const counts = document.createElement('small');
          counts.textContent = `${postCountByUser.get(profile.profile_id||profile.id)||0} posts · ${profile.follower_count || 0} followers · ${profile.following_count || 0} following`;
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

  const profileMoreButton=document.getElementById('profileMoreButton');
  profileMoreButton?.addEventListener('click',e=>{e.stopPropagation();const menu=document.getElementById('profileMoreMenu');if(menu){menu.hidden=!menu.hidden;profileMoreButton.setAttribute('aria-expanded',menu.hidden?'false':'true');}});
  document.addEventListener('click',e=>{const menu=document.getElementById('profileMoreMenu');if(menu&&!menu.contains(e.target)&&e.target!==profileMoreButton){menu.hidden=true;profileMoreButton?.setAttribute('aria-expanded','false');}});
  document.getElementById('openStarredPosts')?.addEventListener('click',loadStarredPhotos);
  document.getElementById('closeStarredPhotos')?.addEventListener('click',()=>{const p=document.getElementById('starredPhotosOverlay');if(p)p.hidden=true;});
  async function loadStarredPhotos(){
    const overlay=document.getElementById('starredPhotosOverlay'),grid=document.getElementById('starredPhotosGrid'),menu=document.getElementById('profileMoreMenu');if(menu)menu.hidden=true;if(overlay)overlay.hidden=false;if(!grid)return;grid.innerHTML='<p class="muted">Loading starred photos…</p>';
    try{const {data:session}=await yunexSupabase.auth.getSession();const user=session?.session?.user;if(!user){grid.textContent='Starred Photos dekhne ke liye login karein.';return;}
      const {data:stars,error}=await yunexSupabase.from('abarox_starred_posts').select('post_id,created_at').eq('user_id',user.id).order('created_at',{ascending:false});if(error)throw error;
      if(!stars?.length){grid.textContent='Abhi koi Starred Photo nahi hai.';return;}
      const ids=[...new Set(stars.map(x=>x.post_id).filter(Boolean))];const {data:posts,error:postErr}=await yunexSupabase.from('abarox_posts').select('id,user_id,image_path,caption,created_at').in('id',ids);if(postErr)throw postErr;
      const byId=new Map((posts||[]).map(p=>[String(p.id),p]));const ordered=ids.map(id=>byId.get(String(id))).filter(p=>p?.image_path);if(!ordered.length){grid.textContent='Starred photos ab available nahi hain.';return;}
      const tiles=await Promise.all(ordered.map(async post=>{const tile=document.createElement('article');tile.className='starred-photo-tile';const img=document.createElement('img');img.alt=post.caption||'Starred photo';img.src=await getSignedPostPhoto(post.image_path);const unstar=document.createElement('button');unstar.type='button';unstar.textContent='★ Unstar';unstar.addEventListener('click',async()=>{unstar.disabled=true;const {error}=await yunexSupabase.from('abarox_starred_posts').delete().eq('user_id',user.id).eq('post_id',post.id);if(error){alert('Unstar nahi ho saka: '+error.message);unstar.disabled=false;return;}tile.remove();if(!grid.querySelector('.starred-photo-tile'))grid.textContent='Abhi koi Starred Photo nahi hai.';});tile.append(img,unstar);return tile;}));grid.replaceChildren(...tiles);
    }catch(e){grid.textContent='Starred Photos load nahi hui: '+e.message;}
  }


  const profileListOverlay=document.getElementById('profileListOverlay');
  document.getElementById('closeProfileList')?.addEventListener('click',()=>{if(profileListOverlay)profileListOverlay.hidden=true;});
  document.querySelectorAll('[data-profile-list]').forEach(button=>button.addEventListener('click',()=>openProfileFollowList(button.dataset.profileList,button.dataset.profileOwner)));
  async function openProfileFollowList(kind,ownerType){
    const overlay=profileListOverlay,list=document.getElementById('profileListResults'),title=document.getElementById('profileListTitle');if(!overlay||!list)return;overlay.hidden=false;title.textContent=kind==='followers'?'Followers':'Following';list.innerHTML='<p class="muted">Loading…</p>';
    try{let ownerId=null;if(ownerType==='self'){const {data}=await yunexSupabase.auth.getSession();ownerId=data?.session?.user?.id;}else ownerId=activeSearchedProfile?.profile_id;
      if(!ownerId){list.textContent='Profile list dekhne ke liye login ya profile access zaroori hai.';return;}
      const key=kind==='followers'?'follower_id':'following_id';const filter=kind==='followers'?'following_id':'follower_id';
      const {data:links,error}=await yunexSupabase.from('follows').select(key).eq(filter,ownerId).limit(500);if(error)throw error;
      const ids=[...new Set((links||[]).map(x=>x[key]).filter(Boolean))];if(!ids.length){list.textContent=kind==='followers'?'No followers yet.':'Not following anyone yet.';return;}
      const {data:profiles,error:profileErr}=await yunexSupabase.from('profiles').select('id,full_name,username,avatar_path,yunex_id,is_private').in('id',ids);if(profileErr)throw profileErr;
      const ordered=ids.map(id=>(profiles||[]).find(p=>p.id===id)).filter(Boolean);if(!ordered.length){list.textContent='Profiles available nahi hain.';return;}
      const rows=await Promise.all(ordered.map(async p=>{const row=document.createElement('button');row.type='button';row.className='profile-follow-row';const avatar=document.createElement('span');avatar.className='profile-follow-avatar';avatar.textContent=(p.full_name||p.username||'A').slice(0,1).toUpperCase();if(p.avatar_path){try{const {data}=await yunexSupabase.storage.from('avatars').createSignedUrl(p.avatar_path,3600);if(data?.signedUrl){avatar.style.backgroundImage=`url("${data.signedUrl}")`;avatar.textContent='';}}catch(_){}}const copy=document.createElement('span');copy.className='profile-follow-copy';const name=document.createElement('b');name.textContent=p.full_name||p.username||'ABAROX User';if(p.id===FOUNDER_AUTH_ID){const crown=document.createElement('span');crown.className='post-founder-crown founder-crown-mark';crown.innerHTML='<svg viewBox="0 0 36 28" aria-hidden="true" focusable="false"><path d="M4 9 11 13 18 3 25 13 32 9 29 23H7Z" fill="#c88b18" stroke="#70470b" stroke-width="1.2" stroke-linejoin="round"/><path d="M4 9 11 13 18 3 18 23H7Z" fill="#f7d66e" opacity=".72"/><path d="M18 3 25 13 32 9 29 23H18Z" fill="#9a6410" opacity=".55"/><path d="M11 13 18 3 18 23H7Z" fill="#ffedaa" opacity=".32"/><path d="M18 3 25 13 18 23Z" fill="#eab43e" opacity=".7"/><path d="M7 19H29L28 24H8Z" fill="#f2c34e" stroke="#87550d" stroke-width=".9"/><path d="M9 21H27" stroke="#fff0b6" stroke-width="1.1" stroke-linecap="round"/><circle cx="11" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="18" cy="4.2" r="1.8" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/><circle cx="25" cy="13" r="1.7" fill="#e9f4ff" stroke="#8a5a12" stroke-width=".6"/></svg>';crown.title='ABAROX Founder';crown.setAttribute('aria-label','ABAROX Founder');name.append(crown);}const handle=document.createElement('small');handle.textContent='@'+(p.username||'user');copy.append(name,handle);row.append(avatar,copy);row.addEventListener('click',()=>{overlay.hidden=true;openSearchedProfile({profile_id:p.id,full_name:p.full_name||'ABAROX User',username:p.username||'user',avatar_path:p.avatar_path||'',is_private:!!p.is_private,abarox_id:p.is_private?'':(p.yunex_id||'')});});return row;}));list.replaceChildren(...rows);
    }catch(e){list.textContent='List load nahi hui: '+e.message;}
  }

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
  if(chatInput){
    const endTyping=()=>{clearTimeout(typingSendTimer);if(typingWasActive)sendTypingState(false);};
    chatInput.addEventListener('input',()=>{
      if(currentView!=='chat'||typingConversation!==activeChatConversationId||!chatInput.value.trim()){endTyping();return;}
      const now=Date.now();if(!typingWasActive||now-typingLastSent>1000){sendTypingState(true);typingLastSent=now;}
      clearTimeout(typingSendTimer);typingSendTimer=setTimeout(endTyping,1800);
    });
    chatInput.addEventListener('blur',endTyping);
    chatInput.form?.addEventListener('submit',endTyping);
  }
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
    clearChatReactionLayers();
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
    finishReactionLayer(layer,3200);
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
    clearChatReactionLayers();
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
    finishReactionLayer(layer,3200);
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
  function getWordTriggeredReaction(text){
    const raw=String(text||'').trim();if(!raw)return null;
    const normalized=raw.toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
    const compact=raw.replace(/[\s\uFE0F\u200D]/g,'');
    // Miss You: cancellation/negation always wins, including the requested Hindi forms.
    const missNegative=/\b(i? ?dont|do not|never|not|no|nahi|nahin|mat)\b.{0,40}\b(miss|yaad)\b/i.test(normalized)
      || /\b(miss|yaad)\b.{0,30}\b(not|never|dont|do not|nahi|nahin|mat|na)\b/i.test(normalized)
      || /\bmai tumhe miss nahi kart[ai]\b|\bmain tumhe miss nahi kart[ai]\b/i.test(normalized)
      || /\bmiss mat karo\b/i.test(normalized);
    if(!missNegative){
      if(/[😞😔]/u.test(raw))return 'miss';
      if(/\b(miss you|i miss you|miss u|i miss u)\b/i.test(normalized)
        || /\bmai tumhe bahut yad kar raha hu\b|\bmai tumhe bahut yad kar rahi hu\b|\bmain tumhe bahut yaad kar raha hoon\b|\bmain tumhe bahut yaad kar rahi hoon\b/i.test(normalized))return 'miss';
    }
    // Angry: only anger expressed by the sender, never calming or asking the other person.
    if(/\bmujhe gussa mat dilao\b/i.test(normalized))return 'angry';
    const angryNegative=/\b(tum|tu|aap)\b.{0,24}\b(gussa|gusse)\b.{0,24}\b(mat|nahi|nahin|kyu|kyon|kyo|kyun|ho|hai)\b/i.test(normalized)
      || /\b(gusse? me ho abhi|gussa kyo ho|gussa kyu ho|gusse me ho|dont be angry|do not be angry|never be angry)\b/i.test(normalized)
      || /\b(gussa|gusse)\b.{0,25}\b(mat|nahi|nahin|kyu|kyon|kyo|kyun)\b/i.test(normalized);
    const explicitAngry=/\b(gussa|gusse)\b/i.test(normalized) && (/\b(mai|main|mujhe)\b/i.test(normalized)||/\b(hu|hoon|hun)\b/i.test(normalized)||/^gussa$/.test(normalized));
    if(!angryNegative){if(/[😠😡]/u.test(raw)||explicitAngry)return 'angry';}
    // Horror is intentionally narrow: only the requested words or emojis.
    if(/[👻💀☠😈👿]/u.test(raw)||/\b(bhatakti aatma|bhutni|bhootni|chudail|tonhi)\b/i.test(normalized))return 'horror';
    // Birthday wishes only; ordinary birthday discussion does not match these greetings.
    if(/\b(happy birthday|happy birthday to you|janm din mubarak ho|janam din mubarak ho|janm din ki dher sari shubhkamnaye|janam din ki dher sari shubhkamnaye)\b/i.test(normalized))return 'birthday';
    if(isKissTrigger(raw))return 'kiss';if(isLoveTrigger(raw))return 'love';return null;
  }
  const wordGifFiles={miss:'miss-you.gif',angry:'angry.gif',horror:'horror.gif',birthday:'birthday.gif'};
  const wordGifDurations={miss:3780,angry:1760,horror:1760,birthday:1620};
  let wordReactionLayer=null,wordReactionTimer=null,lastWordReactionAt=0;
  const wordFxTimes=new Map();
  function allowWordFx(kind, message, rememberOnly=false){
    const key=String(message.conversation_id||activeChatConversationId||'')+':'+kind;
    const at=Date.parse(message.created_at);if(!Number.isFinite(at))return false;
    const last=wordFxTimes.get(key);
    if(last!==undefined && at<last+60000)return false;
    wordFxTimes.set(key,at);return !rememberOnly;
  }
  function finishReactionLayer(layer,ms){
    setTimeout(()=>{if(!layer.isConnected)return;layer.classList.add('is-fading');setTimeout(()=>layer.remove(),400);},ms);
  }
  function clearChatReactionLayers(){
    if(wordReactionTimer)clearTimeout(wordReactionTimer);wordReactionTimer=null;
    [kissGifLayer,loveGifLayer,wordReactionLayer].forEach(layer=>layer?.remove());
    kissGifLayer=null;loveGifLayer=null;wordReactionLayer=null;
  }
  // Remove completed overlays when leaving chat or navigating back.
  document.addEventListener('click',event=>{const nav=event.target.closest?.('[data-view]');if(nav&&nav.dataset.view!=='chat')clearChatReactionLayers();});
  window.addEventListener('popstate',clearChatReactionLayers);
  function playWordTriggeredGif(kind){
    const file=wordGifFiles[kind];if(!file){if(kind==='kiss')return playKissGif();if(kind==='love')return playLoveGif();return false;}
    const now=Date.now();if(now-lastWordReactionAt<900)return false;lastWordReactionAt=now;
    const zone=getKissGifChatZone();if(!zone)return false;clearChatReactionLayers();
    const layer=document.createElement('div');layer.className='abx-kiss-gif-layer';layer.setAttribute('aria-hidden','true');Object.assign(layer.style,{left:`${zone.left}px`,top:`${zone.top}px`,width:`${zone.width}px`,height:`${zone.height}px`});
    const img=document.createElement('img');img.className='abx-kiss-gif-image';img.alt='';img.draggable=false;img.src=new URL('./assets/reactions/'+file,document.baseURI).href;
    img.onerror=()=>{layer.remove();if(wordReactionLayer===layer)wordReactionLayer=null;console.error('ABAROX reaction GIF failed:',img.src);};img.onload=()=>layer.classList.add('is-visible');layer.appendChild(img);document.body.appendChild(layer);wordReactionLayer=layer;
    finishReactionLayer(layer,wordGifDurations[kind]||3000);
    return true;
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

  let chatPinViewer=null, pinPressTimer=null, pinPressStart=null, suppressPinClickUntil=0;
  function readChatPins(){try{return JSON.parse(localStorage.getItem('abarox:chat-pins:'+chatPinViewer)||'[]');}catch{return [];}}
  function toggleChatPin(row){
    if(!chatPinViewer||!row?.dataset.conversationId)return;
    const pins=readChatPins(),id=row.dataset.conversationId,was=pins.includes(id);
    if(!confirm(was?'Unpin this chat?':'Pin this chat to the top?'))return;
    try{localStorage.setItem('abarox:chat-pins:'+chatPinViewer,JSON.stringify(was?pins.filter(x=>x!==id):[id,...pins]));}catch{return;}
    const search=document.getElementById('chatListSearch');renderChatList(search?.value||'');
  }
  function cancelPinPress(){clearTimeout(pinPressTimer);pinPressTimer=null;pinPressStart=null;}
  document.addEventListener('pointerdown',e=>{
    const row=e.target.closest('.chat-list-row');if(!row)return;
    cancelPinPress();pinPressStart={x:e.clientX,y:e.clientY};
    pinPressTimer=setTimeout(()=>{suppressPinClickUntil=Date.now()+1200;toggleChatPin(row);cancelPinPress();},550);
  });
  document.addEventListener('pointermove',e=>{if(pinPressStart&&Math.hypot(e.clientX-pinPressStart.x,e.clientY-pinPressStart.y)>12)cancelPinPress();});
  document.addEventListener('pointerup',cancelPinPress);document.addEventListener('pointercancel',cancelPinPress);
  document.addEventListener('contextmenu',e=>{if(e.target.closest('.chat-list-row'))e.preventDefault();});
  document.addEventListener('click',e=>{if(e.target.closest('.chat-list-row')&&Date.now()<suppressPinClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
  const hugStates=new Map();
  function handleHugMessage(message,viewerId,live){
    const body=String(message.body||'');if(!body.startsWith('ABAROXHUG:'))return false;
    const response=body.match(/^ABAROXHUG:(accept|decline):([0-9a-f-]+)$/i);
    if(response){hugStates.set(response[2],response[1]);document.querySelectorAll('.hug-request-card').forEach(card=>{if(card.dataset.requestId===response[2])updateHugCard(card,response[1]);});return true;}
    if(body!=='ABAROXHUG:request')return true;
    const box=document.getElementById('chatMessages');if(!box||box.querySelector('[data-message-id="'+message.id+'"]'))return true;
    const sent=message.sender_id===viewerId,card=document.createElement('div');card.className='chat-bubble hug-request-card '+(sent?'sent':'received');card.dataset.messageId=message.id;card.dataset.requestId=message.id;
    card.innerHTML='<strong>🤗 Hug request</strong><div class="hug-request-actions"></div>';
    const actions=card.querySelector('.hug-request-actions');
    if(!sent){['accept','decline'].forEach(action=>{const b=document.createElement('button');b.type='button';b.textContent=action==='accept'?'Accept':'Decline';b.onclick=()=>sendHugAction(action,message.id);actions.appendChild(b);});}
    else actions.textContent='Waiting for response';
    if(hugStates.has(message.id))updateHugCard(card,hugStates.get(message.id));
    box.appendChild(card);box.scrollTop=box.scrollHeight;return true;
  }
  function updateHugCard(card,action){card.querySelector('.hug-request-actions').textContent=action==='accept'?'Hug accepted':'Hug request declined';}
  async function sendHugAction(action,requestId=null){
    const conversation=activeChatConversationId,viewer=currentProfileAuthUser?.id;if(!yunexSupabase||!conversation||!viewer)return;
    try{
      let result=await yunexSupabase.rpc('abarox_hug_request',{p_conversation:conversation,p_action:action,p_request:requestId});
      if(result.error)throw result.error;
      if(result.data?.status==='set_gender'){
        const choice=prompt('Private registration gender: Male ya Female?');if(!choice)return;
        const gender=choice.trim().toLowerCase();if(!['male','female'].includes(gender)){alert('Male ya Female likhein.');return;}
        const saved=await yunexSupabase.rpc('abarox_set_hug_gender',{p_gender:gender});if(saved.error)throw saved.error;
        result=await yunexSupabase.rpc('abarox_hug_request',{p_conversation:conversation,p_action:action,p_request:requestId});if(result.error)throw result.error;
      }
      const data=result.data||{};
      if(data.status==='other_unset'){alert('Doosre user ko apna private gender set karna hoga.');return;}
      if(data.status==='cooldown'){alert('Hug ke liye 60 seconds wait karein.');return;}
      if(data.status==='already_answered'){alert('Ye request pehle hi answer ho chuki hai.');return;}
      if(data.status!=='ok'){alert('Hug request abhi available nahi hai.');return;}
      if(activeChatConversationId===conversation){if(data.message)renderSupabaseMessage(data.message,viewer,true);if(data.fx)renderSupabaseMessage(data.fx,viewer,true);}
    }catch(error){console.warn('Hug request failed:',error);alert('Hug request nahi hui: '+(error.message||'Please try again'));}
  }

  // Special reactions are server-authorized events, not visible chat bubbles.
  const specialFxFiles={mm:'abarox-hug-male-male.gif',ff:'abarox-hug-female-female.gif',mf:'abarox-hug-male-female.gif',valentine:'valentine-day.gif'};
  const seenSpecialFx=new Set();
  function isSpecialFxBody(body){return /^ABAROXFX:(mm|ff|mf|valentine)$/.test(String(body||''));}
  function isValentineTrigger(text){return /^happy\s+valentine(?:['’]s|s)?\s+day[!\s❤️]*$/i.test(String(text||'').trim());}
  function showSpecialFx(message){
    if(!message?.id||seenSpecialFx.has(message.id)||!isSpecialFxBody(message.body))return;
    seenSpecialFx.add(message.id);if(seenSpecialFx.size>300)seenSpecialFx.delete(seenSpecialFx.values().next().value);
    const file=specialFxFiles[message.body.split(':')[1]],zone=getKissGifChatZone();if(!file||!zone)return;
    clearChatReactionLayers();
    const layer=document.createElement('div');layer.className='abx-kiss-gif-layer';layer.setAttribute('aria-hidden','true');
    Object.assign(layer.style,{left:`${zone.left}px`,top:`${zone.top}px`,width:`${zone.width}px`,height:`${zone.height}px`});
    const img=document.createElement('img');img.className='abx-kiss-gif-image';img.alt='';img.draggable=false;
    img.onload=()=>layer.classList.add('is-visible');img.onerror=()=>{layer.remove();console.warn('Special GIF failed to load:',file);};
    img.src=new URL('./assets/reactions/'+file,document.baseURI).href;layer.appendChild(img);document.body.appendChild(layer);wordReactionLayer=layer;
    wordReactionTimer=setTimeout(()=>{layer.classList.add('is-fading');setTimeout(()=>{layer.remove();if(wordReactionLayer===layer)wordReactionLayer=null;},400);},file==='valentine-day.gif'?4660:1620);
  }
  async function sendSpecialFx(kind){
    if(!yunexSupabase||!activeChatConversationId||!currentProfileAuthUser?.id){alert('Pehle real ABAROX chat open karein.');return false;}
    const conversation=activeChatConversationId,viewer=currentProfileAuthUser.id;
    try{
      let result=await yunexSupabase.rpc('abarox_send_chat_fx',{p_conversation:conversation,p_kind:kind});
      if(result.error)throw result.error;
      if(result.data?.status==='set_gender'){
        const choice=prompt('Hug GIF ke liye apna private registration gender select karein: Male ya Female');
        if(!choice)return false;const gender=choice.trim().toLowerCase();if(!['male','female'].includes(gender)){alert('Male ya Female likhein.');return false;}
        const saved=await yunexSupabase.rpc('abarox_set_hug_gender',{p_gender:gender});if(saved.error)throw saved.error;
        result=await yunexSupabase.rpc('abarox_send_chat_fx',{p_conversation:conversation,p_kind:kind});if(result.error)throw result.error;
      }
      if(result.data?.status==='other_unset'){alert('Hug GIF ke liye doosre user ki private preference abhi set nahi hai. Unhe apni chat mein Hug button tap karna hoga.');return false;}
      if(result.data?.status==='ok'&&result.data.message&&activeChatConversationId===conversation)renderSupabaseMessage(result.data.message,viewer,true);
      return result.data?.status==='ok'; // Cooldown: no bubble, no animation.
    }catch(error){console.warn('Special reaction failed:',error);alert('Special GIF send nahi hui. Supabase setup check karein: '+(error.message||'Unknown error'));return false;}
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
      renderSupabaseMessage(data,currentProfileAuthUser.id,true);
      rememberMilestoneMessage(data);refreshChatMilestones();
      chatInput.value='';chatInput.focus({preventScroll:true});
      if(isValentineTrigger(value)) await sendSpecialFx('valentine');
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
  const founderNameNode=document.getElementById('founderName');if(founderNameNode)founderNameNode.classList.add('abarox-founder-name');

  const wordForm = document.getElementById('wordForm');
  if (wordForm) wordForm.addEventListener('submit', e => {
    e.preventDefault(); const input = document.getElementById('wordInput'); const word = input.value.trim();
    if (!word) return; wordItems.push(word); document.getElementById('wordChain').textContent = wordItems.join(' · '); input.value = '';
  });
  selectGame('ttt');

  // Message actions: local delete for me, or delete for everyone on own messages.
  let msgPressTimer=null,msgPressStart=null,msgPressSuppress=0;
  function cancelMsgPress(){clearTimeout(msgPressTimer);msgPressTimer=null;msgPressStart=null;}
  function openMessageActions(bubble){
    const id=bubble.dataset.messageId,viewer=currentProfileAuthUser?.id;
    if(!id||!viewer||!bubble.isConnected)return;
    const dialog=document.createElement('dialog');dialog.className='abarox-message-actions';
    const title=document.createElement('strong');title.textContent='Message options';dialog.appendChild(title);
    const add=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;dialog.appendChild(b);};
    const close=()=>{dialog.close();dialog.remove();};
    add('Delete for me',()=>{try{const ids=hiddenMessageIds(viewer);localStorage.setItem(hiddenMessageKey(viewer),JSON.stringify([...new Set([...ids,id])]));bubble.remove();chatListCache.delete(viewer);close();}catch(e){alert('Message delete nahi hua.');}});
    if(bubble.classList.contains('sent')&&!bubble.firstElementChild?.querySelector('.chat-undo-delete')&&bubble.firstElementChild?.textContent!=='This message was deleted')add('Delete for everyone',async()=>{if(!confirm('Delete this message for everyone?'))return;try{const {data,error}=await yunexSupabase.rpc('abarox_delete_own_chat_message_undoable',{p_message:id});if(error)throw error;if(!data)throw new Error('Message unavailable');paintChatMessageBody(bubble,data,viewer);chatListCache.delete(viewer);close();}catch(e){alert('Delete nahi hua: '+(e.message||e));}});
    add('Cancel',close);dialog.addEventListener('close',()=>dialog.remove());document.body.appendChild(dialog);dialog.showModal();
  }
  document.addEventListener('pointerdown',e=>{const bubble=e.target.closest('#chatMessages .chat-bubble[data-message-id]:not(.hug-request-card)');if(!bubble||e.target.closest('.chat-undo-delete')||e.button!==0)return;cancelMsgPress();msgPressStart={x:e.clientX,y:e.clientY};msgPressTimer=setTimeout(()=>{msgPressSuppress=Date.now()+1200;cancelMsgPress();openMessageActions(bubble);},1000);});
  document.addEventListener('pointermove',e=>{if(msgPressStart&&Math.hypot(e.clientX-msgPressStart.x,e.clientY-msgPressStart.y)>12)cancelMsgPress();});
  document.addEventListener('pointerup',cancelMsgPress);document.addEventListener('pointercancel',cancelMsgPress);
  document.addEventListener('contextmenu',e=>{if(e.target.closest('#chatMessages .chat-bubble[data-message-id]'))e.preventDefault();});
})();
