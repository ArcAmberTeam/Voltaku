'use strict';

document.addEventListener('click', async event => {
 const button = event.target.closest('[data-maker-email-code]');
 if (!button) return;
 const form = button.form;
 const status = form.querySelector('#maker-email-status');
 const email = form.elements.email;
 if (!email.reportValidity()) return;
 button.disabled = true;
 status.textContent = '正在发送验证码…';
 try {
  const response = await fetch(button.dataset.makerEmailCode, {
   method: 'POST',
   headers: { 'Content-Type': 'application/json', 'x-csrf-token': form.elements._csrf.value },
   body: JSON.stringify({ email: email.value, token: form.elements.token.value }),
  });
  const result = await response.json();
  status.textContent = response.ok ? result.message : result.error;
  if (response.ok) form.elements.makerEmailCode.focus();
 } catch {
  status.textContent = '暂时无法发送验证码，请刷新页面后重试。';
 } finally {
  button.disabled = false;
 }
});

document.addEventListener('click', event => {
 const link = event.target.closest('a');
 if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0 || link.target === '_blank') return;
 const url = new URL(link.href, location.origin);
 if (url.origin !== location.origin || !/^\/(?:$|(?:resources|feed|read|write|manage|activities|pages)(?:\/|$))/.test(url.pathname)) return;
 event.preventDefault();
 event.stopImmediatePropagation();
 location.href = url.href;
}, true);

(function () {
 let timer;

 function topicCover(topic, className, alt = '') {
  const image = document.createElement('img');
  image.src = '/api/maker/editor/cover/' + encodeURIComponent(topic.coverId);
  image.alt = alt;
  if (className) image.className = className;
  return image;
 }

 async function enhancePreviews(pathname) {
  const nodes = Array.from(document.querySelectorAll('[component="category/topic"]:not(.maker-topic-preview)'))
   .filter(element => /^\d+$/.test(element.dataset.tid)).slice(0, 50);
  if (!nodes.length) return;
  const response = await fetch('/api/maker/articles?ids=' + nodes.map(node => node.dataset.tid).join(','));
  if (!response.ok || pathname !== location.pathname) return;
  const { items } = await response.json();
  for (const topic of items) {
   const node = nodes.find(element => element.dataset.tid === String(topic.tid));
   const title = node?.querySelector('[component="topic/header"]');
   if (!title?.isConnected) continue;
   node.classList.add('maker-topic-preview');
   const excerpt = document.createElement('p');
   excerpt.className = 'maker-native-summary';
   excerpt.textContent = topic.summary;
   title.after(excerpt);
   if (topic.coverId && topic.coverStyle !== 'none') {
    node.querySelectorAll('.topic-thumbs').forEach(element => { element.hidden = true; });
    const link = document.createElement('a');
    link.className = 'maker-preview-cover';
    link.href = '/topic/' + topic.tid;
    link.append(topicCover(topic, '', topic.title));
    title.parentElement.parentElement.append(link);
   }
  }
 }

 function markDiscussion(list) {
  const firstReply = list.querySelector(':scope > [component="post"]:not([data-index="0"])');
  let marker = list.querySelector(':scope > .maker-discussion');
  const created = !marker;
  if (created) {
   marker = document.createElement('li');
   marker.className = 'maker-discussion';
   marker.id = 'discussion';
   const heading = document.createElement('h2');
   heading.textContent = '讨论区';
   marker.append(heading);
  }
  if (firstReply) {
   if (marker.nextElementSibling !== firstReply) firstReply.before(marker);
  } else if (marker.parentElement !== list || marker.nextElementSibling) list.append(marker);
  const guestPrompt = list.parentElement.querySelector('#guest-cta-alert');
  const login = guestPrompt?.querySelector('a[href$="/login"]');
  if (login) {
   guestPrompt.className = 'maker-discussion-signin';
   guestPrompt.removeAttribute('role');
   guestPrompt.removeAttribute('id');
   login.className = 'btn btn-sm btn-outline-secondary';
   login.textContent = '登录后回复';
   guestPrompt.replaceChildren(login);
  }
  if (created && location.hash === '#discussion') requestAnimationFrame(() => marker.scrollIntoView());
 }

 async function enhanceTopic(pathname, tid) {
  const heading = document.querySelector('[component="post/header"]');
  const list = document.querySelector('ul[component="topic"]');
  if (!heading || !list) return;
  markDiscussion(list);
  const content = list.querySelector('[component="post"][data-index="0"] [component="post/content"]');
  if (content) content.classList.add('maker-article-body');
  if (!list.makerArticle) {
   list.makerArticle = fetch('/api/maker/articles/' + tid)
    .then(response => response.ok ? response.json() : null)
    .catch(error => { list.makerArticle = null; throw error; });
  }
  const topic = await list.makerArticle;
  if (!topic || pathname !== location.pathname || !list.isConnected) return;
  if (topic.canEdit && !heading.parentElement.querySelector('.maker-edit-article')) {
   const edit = document.createElement('a');
   edit.className = 'maker-edit-article';
   edit.href = '/write/' + tid;
   edit.textContent = '编辑图文';
   heading.after(edit);
  }
  if (content?.isConnected && topic.coverId && topic.showCover && !content.querySelector('.maker-main-cover')) {
   content.prepend(topicCover(topic, 'maker-main-cover', '帖子封面'));
  }
 }

 async function enhance() {
  const pathname = location.pathname;
  const tid = pathname.match(/^\/topic\/(\d+)(?:\/|$)/)?.[1];
  try {
   if (tid) await enhanceTopic(pathname, tid);
   else await enhancePreviews(pathname);
  } catch (error) { console.warn('帖子预览暂不可用', error.message); }
 }

 const schedule = () => { clearTimeout(timer); timer = setTimeout(enhance, 120); };
 if (window.jQuery) {
  window.jQuery(window).on('action:ajaxify.end action:topics.loaded action:posts.loaded', schedule);
  window.jQuery(schedule);
 } else window.addEventListener('load', schedule);
})();
