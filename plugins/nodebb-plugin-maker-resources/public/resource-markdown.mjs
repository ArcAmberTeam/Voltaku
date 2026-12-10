import './resource-markdown-it.js';

const parser = globalThis.markdownit({ html: false, breaks: true });
const defaultValidate = parser.validateLink;
parser.validateLink = url => defaultValidate(url) && !/^data:/i.test(url);

const stylesheet = document.createElement('link');
stylesheet.rel = 'stylesheet';
stylesheet.href = new URL('./resource-markdown.css?v=1', import.meta.url);
document.head.append(stylesheet);

export function renderDescription(source) {
 return parser.render(String(source || ''));
}

const formats = [
 ['标题', '## ', '', '小节标题'],
 ['加粗', '**', '**', '重点文字'],
 ['列表', '- ', '', '步骤说明'],
 ['引用', '> ', '', '引用内容'],
 ['代码块', '```\n', '\n```', '代码'],
 ['链接', '[', '](https://example.com)', '链接文字'],
];

export function editorMarkup(escapedSource) {
 return `<section class="resource-md-editor">
  <div class="md-top"><label for="resource-description">详细说明</label>
   <div class="md-modes"><button type="button" data-mode="edit" aria-pressed="true">编辑</button><button type="button" data-mode="preview" aria-pressed="false">预览</button></div>
  </div>
  <div class="md-frame">
   <div class="md-tools" role="group" aria-label="Markdown 格式">
    ${formats.map(([name], index) => `<button type="button" data-format="${index}">${name}</button>`).join('')}
    <button type="button" data-image>插入图片</button>
    <input type="file" hidden accept="image/png,image/jpeg,image/webp" data-file>
   </div>
   <textarea id="resource-description" name="description" required minlength="10" maxlength="20000" rows="12" placeholder="介绍项目用途、材料、制作步骤和测试结果…">${escapedSource}</textarea>
   <div class="resource-md-body md-preview" aria-label="详细说明预览" hidden></div>
  </div>
  <div class="md-foot"><span role="status">支持 Markdown，可粘贴或拖入图片。</span><small data-count></small></div>
 </section>`;
}

export function mountEditor(form, csrf) {
 const editor = form.querySelector('.resource-md-editor');
 const source = form.elements.description;
 const tools = editor.querySelector('.md-tools');
 const preview = editor.querySelector('.md-preview');
 const status = editor.querySelector('[role=status]');
 const picker = editor.querySelector('[data-file]');
 let busy = false;
 function mode(previewing) {
  preview.hidden = !previewing;
  source.hidden = tools.hidden = previewing;
  for (const button of editor.querySelectorAll('[data-mode]')) {
   button.setAttribute('aria-pressed', String((button.dataset.mode === 'preview') === previewing));
  }
  if (previewing) {
   preview.innerHTML = renderDescription(source.value);
   if (!source.value.trim()) preview.textContent = '还没有填写详细说明。';
  }
 }
 function count() {
  editor.querySelector('[data-count]').textContent = source.value.length + ' / ' + source.maxLength;
 }
 function insert(value, start, end, selectFrom = value.length, selectTo = selectFrom) {
  if (source.value.length - (end - start) + value.length > source.maxLength) {
   status.textContent = '详细说明最多可写 20000 个字符。';
   return false;
  }
  source.setRangeText(value, start, end, 'end');
  source.focus();
  source.setSelectionRange(start + selectFrom, start + selectTo);
  source.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
 }
 source.addEventListener('input', count);
 source.addEventListener('invalid', () => mode(false));
 count();
 editor.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || busy) return;
  if (button.dataset.mode) return mode(button.dataset.mode === 'preview');
  if (button.hasAttribute('data-image')) return picker.click();
  const format = formats[button.dataset.format];
  if (!format) return;
  let [, prefix, suffix, placeholder] = format;
  const start = source.selectionStart, end = source.selectionEnd;
  const selected = source.value.slice(start, end) || placeholder;
  if (['## ', '- ', '> ', '```\n'].includes(prefix)) {
   if (start && source.value[start - 1] !== '\n') prefix = '\n' + prefix;
   if (end < source.value.length && source.value[end] !== '\n') suffix += '\n';
  }
  insert(prefix + selected + suffix, start, end, prefix.length, prefix.length + selected.length);
 });
 async function upload(files) {
  if (!files.length || busy) return;
  if (files.some(file => !['image/png','image/jpeg','image/webp'].includes(file.type))) {
   status.textContent = '请选择 PNG、JPG 或 WebP 图片。';
   return;
  }
  const start = source.selectionStart, end = source.selectionEnd;
  busy = source.readOnly = true;
  editor.setAttribute('aria-busy','true');
  status.textContent = '正在上传图片…';
  try {
   const body = new FormData();
   for (const file of files) body.append('files[]', file);
   const response = await fetch('/api/post/upload', {
    method: 'POST', headers: { 'x-csrf-token': csrf }, body,
   });
   const data = await response.json();
   if (!response.ok || !data.response?.images?.length) throw Error(data.status?.message || '上传失败，请检查图片大小和上传权限。');
   const images = data.response.images.map(({ url, name }) => {
    const address = new URL(url, location.origin);
    if (!['http:', 'https:'].includes(address.protocol)) throw Error('图片地址不可用。');
    const href = address.origin === location.origin ? address.pathname + address.search : address.href;
    const alt = String(name || '项目插图').replace(/[\[\]\\\r\n]/g, ' ').replace(/\.[^.]+$/, '');
    return '![' + alt + '](<' + href + '>)';
   });
   if (insert('\n\n' + images.join('\n\n') + '\n\n', start, end)) status.textContent = '图片已插入，可修改方括号中的图片说明。';
  } catch (err) {
   status.textContent = err instanceof SyntaxError ? '上传失败，请重新登录后重试。' : err.message;
  } finally {
   busy = source.readOnly = false;
   editor.removeAttribute('aria-busy');
   picker.value = '';
  }
 }
 picker.addEventListener('change', () => upload([...picker.files]));
 source.addEventListener('paste', event => {
  const files = [...event.clipboardData.files];
  if (files.length) { event.preventDefault(); upload(files); }
 });
 source.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
 });
 source.addEventListener('drop', event => {
  if (event.dataTransfer.files.length) { event.preventDefault(); upload([...event.dataTransfer.files]); }
 });
 form.addEventListener('submit', event => {
  if (busy) { event.preventDefault(); event.stopImmediatePropagation(); status.textContent = '请等待插图上传完成。'; }
 }, true);
}
