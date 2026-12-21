import "./style.css";

const $ = (selector, scope = document) => scope.querySelector(selector);
const logoURL = `${import.meta.env.BASE_URL}nexus.svg`;
let token = localStorage.getItem("nexus_token");
let me = null;
let activeChat = null;
let socket = null;

function serverURL() {
  return localStorage.getItem("nexus_server")
    || (window.Capacitor?.isNativePlatform?.() ? "http://10.0.2.2:3001" : "http://localhost:3001");
}

async function api(path, options = {}) {
  const response = await fetch(serverURL() + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Ошибка сервера");
  return data;
}

function icon(name, size = 24) {
  const icons = {
    chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7A8.38 8.38 0 0 1 4 11.5 8.5 8.5 0 0 1 8.7 3.9a8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-1.91 1.91-.06-.06A1.65 1.65 0 0 0 16 18.4a1.65 1.65 0 0 0-1 .6l-.09.1V21h-2.7v-1.9l-.09-.1a1.65 1.65 0 0 0-1-.6 1.65 1.65 0 0 0-1.82.33l-.06.06-1.91-1.91.06-.06A1.65 1.65 0 0 0 7.7 15a1.65 1.65 0 0 0-.6-1l-.1-.09H5.1v-2.7H7l.1-.09a1.65 1.65 0 0 0 .6-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06 1.91-1.91.06.06A1.65 1.65 0 0 0 11.1 6a1.65 1.65 0 0 0 1-.6l.09-.1V3.4h2.7V5.3l.09.1a1.65 1.65 0 0 0 1 .6 1.65 1.65 0 0 0 1.82-.33l.06-.06 1.91 1.91-.06.06A1.65 1.65 0 0 0 19.4 9c.18.36.4.69.6 1l.1.09H22v2.7h-1.9l-.1.09a1.65 1.65 0 0 0-.6 1z"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.32 1.78.6 2.63a2 2 0 0 1-.45 2.11L8 9.73a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.85.28 1.73.48 2.63.6A2 2 0 0 1 22 16.92z"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    logout: '<path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>'
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
}

function avatar(user, size = "medium") {
  const letter = (user?.name || "?").trim()[0]?.toUpperCase() || "?";
  if (user?.avatar) return `<img class="avatar ${size}" src="${escapeHTML(user.avatar)}" alt="">`;
  const colors = ["#6d5dfc", "#2a9d8f", "#e76f51", "#3a86ff", "#9b5de5"];
  const color = colors[(user?.id || 0) % colors.length];
  return `<div class="avatar ${size}" style="background:${color}">${escapeHTML(letter)}</div>`;
}

function authScreen() {
  document.querySelector("#app").innerHTML = `
    <main class="auth-page">
      <div class="auth-card">
        <img class="auth-logo" src="${logoURL}" alt="Nexus">
        <h1>Nexus</h1>
        <p class="auth-subtitle">Общайтесь быстро и безопасно</p>
        <form id="auth-form">
          <label class="field" id="name-field" hidden><span>Имя</span><input name="name" autocomplete="name"></label>
          <label class="field"><span id="login-label">Номер или юзернейм</span><input name="login" required autocomplete="username"></label>
          <label class="field" id="phone-field" hidden><span>Номер телефона</span><input name="phone" inputmode="tel" autocomplete="tel"></label>
          <label class="field"><span>Пароль</span><input name="password" type="password" required autocomplete="current-password"></label>
          <p class="form-error" id="form-error"></p>
          <button class="primary-button" type="submit">Войти</button>
        </form>
        <button class="text-button" id="toggle-auth">Создать аккаунт</button>
        <button class="text-button server-button" id="server-settings">Адрес сервера: ${escapeHTML(serverURL())}</button>
      </div>
    </main>`;

  let register = false;
  $("#toggle-auth").addEventListener("click", () => {
    register = !register;
    $("#name-field").hidden = !register;
    $("#phone-field").hidden = !register;
    $("#login-label").textContent = register ? "Юзернейм" : "Номер или юзернейм";
    $(".primary-button").textContent = register ? "Создать аккаунт" : "Войти";
    $("#toggle-auth").textContent = register ? "Уже есть аккаунт" : "Создать аккаунт";
    $('[name="login"]').autocomplete = register ? "username" : "username";
  });
  $("#server-settings").addEventListener("click", () => {
    const value = prompt("Адрес API сервера Nexus", serverURL());
    if (!value) return;
    try {
      const url = new URL(value.trim());
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
      localStorage.setItem("nexus_server", url.origin);
      $("#server-settings").textContent = "Адрес сервера: " + url.origin;
    } catch {
      $("#form-error").textContent = "Введите корректный адрес сервера, например https://chat.example.com";
    }
  });

  $("#auth-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const button = $(".primary-button");
    button.disabled = true;
    $("#form-error").textContent = "";
    try {
      let result;
      if (register) {
        const username = form.get("login").trim();
        result = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ name: form.get("name"), username, phone: form.get("phone"), password: form.get("password") })
        });
      } else {
        result = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ login: form.get("login"), password: form.get("password") })
        });
      }
      token = result.token;
      me = result.user;
      localStorage.setItem("nexus_token", token);
      mainScreen();
    } catch (error) {
      $("#form-error").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

async function mainScreen() {
  document.querySelector("#app").innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <header class="sidebar-header">
          <button class="icon-button" id="menu-button" aria-label="Меню">${icon("menu")}</button>
          <div class="search-wrap">${icon("search", 20)}<input id="chat-search" placeholder="Поиск"></div>
        </header>
        <div class="chat-list" id="chat-list"></div>
        <button class="compose-button" id="new-chat" aria-label="Новый чат">${icon("edit")}</button>
      </aside>
      <section class="chat-pane" id="chat-pane">
        <div class="empty-chat"><img src="${logoURL}" alt=""><p>Выберите чат</p></div>
      </section>
    </div>
    <div class="overlay" id="overlay" hidden></div>
    <aside class="drawer" id="drawer" hidden></aside>`;

  $("#new-chat").addEventListener("click", openSearch);
  $("#menu-button").addEventListener("click", openDrawer);
  $("#chat-search").addEventListener("input", event => renderChats(event.target.value));
  await renderChats();
  connectSocket();
}

async function renderChats(query = "") {
  try {
    const chats = await api("/api/chats");
    const list = $("#chat-list");
    const filtered = chats.filter(chat => {
      const title = chatTitle(chat).toLowerCase();
      return title.includes(query.toLowerCase());
    });
    list.innerHTML = filtered.map(chat => {
      const person = chat.members?.[0];
      return `<button class="chat-row ${activeChat?.id === chat.id ? "active" : ""}" data-chat-id="${chat.id}">
        ${avatar(person, "large")}
        <div class="chat-row-text"><div class="chat-row-name">${escapeHTML(chatTitle(chat))}</div><div class="chat-row-preview">Нажмите для открытия</div></div>
      </button>`;
    }).join("") || '<div class="chat-list-empty">Чатов пока нет</div>';
    document.querySelectorAll(".chat-row").forEach(row => row.addEventListener("click", () => openChat(Number(row.dataset.chatId), chats)));
  } catch (error) {
    if (error.message.includes("Сессия")) logout();
  }
}

function chatTitle(chat) {
  if (chat.title) return chat.title;
  return chat.members?.[0]?.name || "Без имени";
}

async function openChat(chatId, knownChats) {
  let chats = knownChats;
  if (!chats) chats = await api("/api/chats");
  activeChat = chats.find(chat => chat.id === chatId) || { id: chatId };
  await renderChats();
  const person = activeChat.members?.[0];
  $("#chat-pane").innerHTML = `
    <header class="chat-header">
      <button class="icon-button mobile-back" id="chat-back">${icon("back")}</button>
      ${avatar(person)}
      <div class="chat-header-info"><strong>${escapeHTML(chatTitle(activeChat))}</strong><span>${person ? "@" + escapeHTML(person.username) : "член беседы"}</span></div>
    </header>
    <div class="messages" id="messages"></div>
    <form class="composer" id="composer">
      <input id="message-input" placeholder="Сообщение" autocomplete="off">
      <button type="submit" class="send-button" aria-label="Отправить">${icon("send", 22)}</button>
    </form>`;
  $("#chat-back").addEventListener("click", () => {
    activeChat = null;
    document.querySelector("#chat-pane").innerHTML = `<div class="empty-chat"><img src="${logoURL}" alt=""><p>Выберите чат</p></div>`;
  });
  $("#composer").addEventListener("submit", async event => {
    event.preventDefault();
    const input = $("#message-input");
    const body = input.value.trim();
    if (!body) return;
    input.value = "";
    try {
      await api(`/api/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ body }) });
      await loadMessages();
    } catch (error) {
      alert(error.message);
    }
  });
  await loadMessages();
}

async function loadMessages() {
  if (!activeChat) return;
  try {
    const messages = await api(`/api/chats/${activeChat.id}/messages`);
    const container = $("#messages");
    if (!container) return;
    container.innerHTML = messages.map(message => `
      <div class="message ${message.sender_id === me.id ? "mine" : ""}">
        ${message.sender_id !== me.id ? `<span class="message-name">${escapeHTML(message.sender_name)}</span>` : ""}
        <span class="message-text">${escapeHTML(message.body)}</span>
      </div>
    `).join("");
    container.scrollTop = container.scrollHeight;
  } catch (error) {
    console.error(error);
  }
}

async function openSearch() {
  $("#overlay").hidden = false;
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.innerHTML = `
    <header class="modal-header"><strong>Новый чат</strong><button class="icon-button" id="close-modal">${icon("close")}</button></header>
    <div class="modal-search">${icon("search",20)}<input id="user-search" placeholder="Имя или юзернейм"></div>
    <div class="user-results" id="user-results"></div>`;
  document.body.append(modal);
  $("#close-modal").addEventListener("click", closeModal);
  $("#overlay").addEventListener("click", closeModal, { once: true });
  $("#user-search").addEventListener("input", async event => {
    const q = event.target.value.trim();
    if (!q) return $("#user-results").innerHTML = "";
    const users = await api("/api/users/search?q=" + encodeURIComponent(q));
    $("#user-results").innerHTML = users.map(user => `
      <button class="user-row" data-user-id="${user.id}">
        ${avatar(user)}
        <div><strong>${escapeHTML(user.name)}</strong><span>@${escapeHTML(user.username)}</span></div>
      </button>
    `).join("") || '<div class="chat-list-empty">Ничего не найдено</div>';
    document.querySelectorAll(".user-row").forEach(row => row.addEventListener("click", async () => {
      const chat = await api("/api/chats/direct", { method: "POST", body: JSON.stringify({ userId: Number(row.dataset.userId) }) });
      closeModal();
      await renderChats();
      await openChat(chat.id);
    }));
  });
  $("#user-search").focus();
}

function closeModal() {
  $(".modal")?.remove();
  $("#overlay").hidden = true;
}

async function openDrawer() {
  me = me || await api("/api/me");
  $("#overlay").hidden = false;
  const drawer = $("#drawer");
  drawer.hidden = false;
  drawer.innerHTML = `
    <div class="drawer-profile">
      ${avatar(me, "large")}
      <div><strong>${escapeHTML(me.name)}</strong><span>@${escapeHTML(me.username)}</span></div>
    </div>
    <button class="drawer-item" id="edit-profile">${icon("edit")}<span>Редактировать профиль</span></button>
    <button class="drawer-item" id="logout">${icon("logout")}<span>Выйти</span></button>`;
  $("#overlay").addEventListener("click", closeDrawer, { once: true });
  $("#edit-profile").addEventListener("click", openProfile);
  $("#logout").addEventListener("click", logout);
}

function closeDrawer() {
  $("#drawer").hidden = true;
  $("#overlay").hidden = true;
}

function openProfile() {
  closeDrawer();
  $("#overlay").hidden = false;
  const modal = document.createElement("div");
  modal.className = "modal profile-modal";
  modal.innerHTML = `
    <header class="modal-header"><strong>Редактирование профиля</strong><button class="icon-button" id="close-profile">${icon("close")}</button></header>
    <form id="profile-form" class="profile-form">
      <label class="field"><span>Имя</span><input name="name" value="${escapeHTML(me.name)}"></label>
      <label class="field"><span>Юзернейм</span><input name="username" value="${escapeHTML(me.username)}"></label>
      <label class="field"><span>Телефон</span><input name="phone" value="${escapeHTML(me.phone || "")}" inputmode="tel"></label>
      <label class="field"><span>О себе</span><textarea name="bio" rows="3">${escapeHTML(me.bio || "")}</textarea></label>
      <label class="field"><span>Ссылка на фото профиля</span><input name="avatar" value="${escapeHTML(me.avatar || "")}" type="url" placeholder="https://..."></label>
      <button class="primary-button" type="submit">Сохранить</button>
    </form>`;
  document.body.append(modal);
  $("#close-profile").addEventListener("click", closeModal);
  $("#overlay").addEventListener("click", closeModal, { once: true });
  $("#profile-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      me = await api("/api/me", {
        method: "PATCH",
        body: JSON.stringify(Object.fromEntries(form))
      });
      closeModal();
      openDrawer();
    } catch (error) {
      alert(error.message);
    }
  });
}

function logout() {
  token = null;
  me = null;
  localStorage.removeItem("nexus_token");
  socket?.close();
  authScreen();
}

function connectSocket() {
  socket?.close();
  const url = serverURL().replace(/^http/, "ws") + "/ws?token=" + encodeURIComponent(token);
  socket = new WebSocket(url);
  socket.addEventListener("message", event => {
    const data = JSON.parse(event.data);
    if (data.type === "message" && activeChat?.id === data.message.chat_id) loadMessages();
  });
}

async function start() {
  if (token) {
    try {
      me = await api("/api/me");
      mainScreen();
      return;
    } catch {
      localStorage.removeItem("nexus_token");
      token = null;
    }
  }
  authScreen();
}

start();
