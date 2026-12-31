import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Clipboard,
  Edit3,
  Image as ImageIcon,
  Layers,
  ListTree,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  apiAddWord,
  apiAskGemini,
  apiDeleteWord,
  apiListWords,
  apiOcrWord,
  apiParseGeminiText,
  apiPing,
  apiSuggestPrompts,
  apiUpdateWord,
  apiUploadImage,
  ChatMessage,
} from './lib/api';
import { normalizeText } from './lib/normalize';
import {
  DEFAULT_QUICK_PROMPTS,
  hasValidSettings,
  loadCachedWords,
  loadFavorites,
  loadQuickPrompts,
  loadSettings,
  saveCachedWords,
  saveFavorites,
  saveQuickPrompts,
  saveSettings,
} from './lib/storage';
import { AppSettings, Category, DraftWord, WordItem } from './types';

type Tab = 'words' | 'study' | 'settings';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[\s\S]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{renderInlineMarkdown(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{renderInlineMarkdown(part.slice(1, -1))}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

function renderMarkdownText(text: string): React.ReactNode {
  return text.split('\n').map((line, i, arr) => {
    const headingMatch = line.match(/^\s*#{1,6}\s+(.*)$/);
    const newline = i < arr.length - 1 ? '\n' : null;
    if (headingMatch) {
      return (
        <span key={i}>
          <strong style={{ display: 'inline-block', fontSize: 15, marginTop: 4, color: '#0f172a' }}>
            {renderInlineMarkdown(headingMatch[1])}
          </strong>
          {newline}
        </span>
      );
    }
    const bulletMatch = line.match(/^(\s*)[*-]\s+(.*)$/);
    const content = bulletMatch
      ? `${bulletMatch[1]}• ${bulletMatch[2]}`
      : line;
    return (
      <span key={i}>
        {renderInlineMarkdown(content)}
        {newline}
      </span>
    );
  });
}

function compressImageForOcr(file: File, maxDim = 1024, quality = 0.75): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        readFileAsDataUrl(file).then((dataUrl) => resolve({ dataUrl, mimeType: file.type || 'image/jpeg' }), reject);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({ dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      readFileAsDataUrl(file).then((dataUrl) => resolve({ dataUrl, mimeType: file.type || 'image/jpeg' }), reject);
    };
    img.src = url;
  });
}

export default function App() {
  const [tab, setTab] = useState<Tab>('words');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [words, setWords] = useState<WordItem[]>(() =>
    hasValidSettings(loadSettings()) ? loadCachedWords() : [],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters & pagination
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [catFilter, setCatFilter] = useState<'全部' | '收藏' | Category>('全部');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavorites());
  const [visibleCount, setVisibleCount] = useState(60);

  useEffect(() => {
    setVisibleCount(60);
  }, [deferredQuery, catFilter]);

  // Add/Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [draft, setDraft] = useState<DraftWord>({
    category: '口语',
    es: '',
    zh: '',
    note: '',
    image_url: '',
  });
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('');
  const [recognizing, setRecognizing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStage, setOcrStage] = useState('');
  const [geminiText, setGeminiText] = useState('');
  const [parsingText, setParsingText] = useState(false);

  // Lightbox preview
  const [lightboxUrl, setLightboxUrl] = useState('');

  // Related words modal
  const [relatedTarget, setRelatedTarget] = useState<WordItem | null>(null);

  // In-app Ask Gemini chat modal
  const [aiWord, setAiWord] = useState<WordItem | null>(null);
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [suggestedPrompts, setSuggestedPrompts] = useState<string[]>([]);
  const [suggestingPrompts, setSuggestingPrompts] = useState(false);
  const [quickPrompts, setQuickPrompts] = useState<string[]>(() => loadQuickPrompts());
  const [quickPromptsDraft, setQuickPromptsDraft] = useState<string>(() =>
    loadQuickPrompts().join('\n'),
  );

  // Study state
  const [studyMode, setStudyMode] = useState<'review' | 'browse'>('browse');
  const [shuffleMode, setShuffleMode] = useState(true);
  const [studyIndex, setStudyIndex] = useState(0);
  const [studyHistory, setStudyHistory] = useState<number[]>([]);
  const [flipped, setFlipped] = useState(false);

  // Settings form state
  const [formUrl, setFormUrl] = useState(settings.apiUrl);
  const [formKey, setFormKey] = useState(settings.apiKey);
  const [testing, setTesting] = useState(false);

  const configured = hasValidSettings(settings);

  async function refreshWords(targetSettings = settings, silent = false) {
    if (!hasValidSettings(targetSettings)) return;
    if (!silent) setLoading(true);
    setError('');
    try {
      const list = await apiListWords(targetSettings);
      const isLegacy = (w: WordItem) => Boolean(w.created_at?.startsWith('2026-12-24T22:53:53'));
      // Newly added words stay at the top (newest first); legacy imported batch keeps original order
      const newer = list.filter((w) => !isLegacy(w)).reverse();
      const legacy = list.filter((w) => isLegacy(w));
      const merged = [...newer, ...legacy];
      setWords(merged);
      saveCachedWords(merged);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : '加载词库失败');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    if (configured && words.length > 0) {
      saveCachedWords(words);
    }
  }, [configured, words]);

  useEffect(() => {
    if (configured) {
      refreshWords(settings, words.length > 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  function toggleFavorite(id: string) {
    setFavoriteIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      saveFavorites(next);
      return next;
    });
  }

  // Fuzzy accent/tilde-insensitive search across es, zh, note
  const filteredWords = useMemo(() => {
    const q = normalizeText(deferredQuery.trim());
    return words.filter((w) => {
      if (catFilter === '收藏' && !favoriteSet.has(w.id)) return false;
      if (catFilter !== '全部' && catFilter !== '收藏' && w.category !== catFilter) return false;
      if (!q) return true;
      return (
        normalizeText(w.es).includes(q) ||
        normalizeText(w.zh).includes(q) ||
        normalizeText(w.note).includes(q)
      );
    });
  }, [words, deferredQuery, catFilter, favoriteSet]);

  const studyPool = useMemo(() => {
    if (catFilter === '收藏') return words.filter((w) => favoriteSet.has(w.id));
    return catFilter === '全部' ? words : words.filter((w) => w.category === catFilter);
  }, [words, catFilter, favoriteSet]);

  const currentStudyWord =
    studyPool.length > 0 ? studyPool[studyIndex % studyPool.length] : null;

  const relatedNeighbors = useMemo(() => {
    if (!relatedTarget) return [];
    const idx = words.findIndex((w) => w.id === relatedTarget.id);
    if (idx === -1) return [relatedTarget];
    const start = Math.max(0, idx - 5);
    const end = Math.min(words.length, idx + 6);
    return words.slice(start, end);
  }, [relatedTarget, words]);

  function pickNextStudyIndex() {
    if (studyPool.length <= 1) return 0;
    if (shuffleMode) {
      return Math.floor(Math.random() * studyPool.length);
    }
    return (studyIndex + 1) % studyPool.length;
  }

  function openAddModal() {
    setEditingWord(null);
    setUploadSuccess(false);
    setUploadProgress(0);
    setUploadStage('');
    setOcrProgress(0);
    setOcrStage('');
    setGeminiText('');
    setParsingText(false);
    setDraft({
      category: catFilter === '口译' ? '口译' : '口语',
      es: '',
      zh: '',
      note: '',
      image_url: '',
    });
    setModalOpen(true);
  }

  function openEditModal(item: WordItem) {
    setEditingWord(item);
    setUploadSuccess(false);
    setUploadProgress(0);
    setUploadStage('');
    setOcrProgress(0);
    setOcrStage('');
    setGeminiText('');
    setParsingText(false);
    setDraft({
      category: item.category === '口译' ? '口译' : '口语',
      es: item.es,
      zh: item.zh,
      note: item.note,
      image_url: item.image_url || '',
    });
    setModalOpen(true);
  }

  async function handleImageFile(file: File) {
    if (!configured) {
      setError('请先在「设置」连接 Google 表格后再上传图片');
      return;
    }
    setUploadingImg(true);
    setUploadSuccess(false);
    setUploadProgress(15);
    setUploadStage('正在读取图片…');
    setError('');
    const timer = window.setInterval(() => {
      setUploadProgress((p) => {
        if (p >= 88) return p;
        return p + 6;
      });
    }, 350);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setUploadProgress(35);
      setUploadStage('正在上传到 Google Drive…');
      const imageUrl = await apiUploadImage(settings, {
        dataUrl,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name || `vocab_${Date.now()}.png`,
      });
      setUploadProgress(100);
      setUploadStage('上传完成！');
      setDraft((prev) => ({ ...prev, image_url: imageUrl }));
      setUploadSuccess(true);
      setNotice('图片上传成功！已保存到 Google Drive「西语词库_图片」文件夹');
    } catch (err) {
      setUploadProgress(0);
      setUploadStage('');
      setError(err instanceof Error ? err.message : '图片上传失败（请确认已重新部署新版 Code.gs）');
    } finally {
      window.clearInterval(timer);
      setUploadingImg(false);
    }
  }

  async function handlePasteButtonClick() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setError('当前浏览器不支持按钮读取剪贴板，请直接按 Ctrl+V 粘贴或点「从文件夹上传」');
      return;
    }
    setError('');
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1] || 'png';
          const file = new File([blob], `clipboard_${Date.now()}.${ext}`, { type: imgType });
          await handleImageFile(file);
          return;
        }
      }
      setError('剪贴板里没有找到图片，请先截图或复制图片后再点一次');
    } catch {
      setError('无法读取剪贴板（请允许浏览器剪贴板权限，或直接按 Ctrl+V 粘贴）');
    }
  }

  async function handleOcrFile(file: File) {
    if (!configured) {
      setError('请先在「设置」连接 Google 表格后再使用识图功能');
      return;
    }
    setRecognizing(true);
    setOcrProgress(15);
    setOcrStage('正在压缩截图以加快识别…');
    setError('');
    const timer = window.setInterval(() => {
      setOcrProgress((p) => (p >= 90 ? p : p + 5));
    }, 500);
    try {
      const compressed = await compressImageForOcr(file);
      setOcrProgress(40);
      setOcrStage('正在发送给 Gemini 识图…');
      const res = await apiOcrWord(settings, compressed);
      setOcrProgress(100);
      setOcrStage('识别成功！已自动填入');
      if (!res.es && !res.zh) {
        setError('未识别出词条内容，请换一张更清晰的截图重试');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        es: res.es || prev.es,
        zh: res.zh || prev.zh,
        category: res.category || prev.category,
        // Never overwrite note — reserved strictly for manual input
      }));
      setNotice(
        res.category
          ? `已识别截图并自动填入（AI 建议分类：${res.category}），请核对或微调后保存`
          : '已识别截图并自动填入，请核对或微调后保存',
      );
    } catch (err) {
      setOcrProgress(0);
      setOcrStage('');
      setError(err instanceof Error ? err.message : '识图失败，请确认已在脚本属性配置 GEMINI_API_KEY');
    } finally {
      window.clearInterval(timer);
      setRecognizing(false);
    }
  }

  async function handleParseGeminiText() {
    const content = geminiText.trim();
    if (!configured) {
      setError('请先在「设置」连接 Google 表格后再使用提取功能');
      return;
    }
    if (!content) {
      setError('请先粘贴 Gemini 的回答内容');
      return;
    }
    setParsingText(true);
    setError('');
    try {
      const res = await apiParseGeminiText(settings, content);
      if (!res.es && !res.zh) {
        setError('未能提取出有效词条，请检查文本内容');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        es: res.es || prev.es,
        zh: res.zh || prev.zh,
        category: res.category || prev.category,
        // Never overwrite note — reserved strictly for manual input
      }));
      setGeminiText('');
      setNotice(
        res.category
          ? `已从 Gemini 回答中整理填入（AI 建议分类：${res.category}），备注留给你手动填写`
          : '已从 Gemini 回答中整理填入西语和中文，备注留给你手动填写',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '提取失败，请确认已更新并部署最新 Code.gs');
    } finally {
      setParsingText(false);
    }
  }

  function openAiChat(word: WordItem) {
    setAiWord(word);
    setAiMessages([]);
    setAiInput('');
    setAiError('');
    setAiLoading(false);
    setSuggestedPrompts([]);
    if (word.id !== '__global__' && configured) {
      setSuggestingPrompts(true);
      apiSuggestPrompts(settings, word)
        .then((prompts) => {
          setSuggestedPrompts(prompts);
        })
        .catch(() => {
          // Silently fall back to user's saved quick prompts on error
          setSuggestedPrompts([]);
        })
        .finally(() => {
          setSuggestingPrompts(false);
        });
    } else {
      setSuggestingPrompts(false);
    }
  }

  function openGlobalAiChat() {
    openAiChat({
      id: '__global__',
      category: '',
      es: '自由提问',
      zh: '不限词条',
      note: '',
      created_at: '',
      updated_at: '',
      mastery: '0',
      review_count: '0',
      next_review: '',
    });
  }

  function goToSearch() {
    setTab('words');
    window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
  }

  async function sendAiMessage(customText?: string) {
    if (!aiWord) return;
    const text = (customText ?? aiInput).trim();
    if (!text || aiLoading) return;
    if (!configured) {
      setAiError('请先在「设置」连接 Google 表格后再使用');
      return;
    }
    const nextMessages: ChatMessage[] = [...aiMessages, { role: 'user', text }];
    setAiMessages(nextMessages);
    setAiInput('');
    setAiError('');
    setAiLoading(true);
    try {
      const reply = await apiAskGemini(settings, aiWord, nextMessages);
      setAiMessages([...nextMessages, { role: 'model', text: reply || '（未返回内容）' }]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '请求失败，请确认已更新并部署最新 Code.gs');
    } finally {
      setAiLoading(false);
    }
  }

  function handleModalPaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleImageFile(file);
          return;
        }
      }
    }
  }

  async function handleSaveWord(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.es.trim() && !draft.zh.trim()) {
      setError('西语和中文不能同时为空');
      return;
    }
    const payload: DraftWord = {
      category: draft.category,
      es: draft.es.trim(),
      zh: draft.zh.trim(),
      note: draft.note.trim(),
      image_url: draft.image_url || '',
    };
    const nowIso = new Date().toISOString();
    const targetEdit = editingWord;

    setError('');
    setModalOpen(false);
    setSaving(false);

    if (targetEdit) {
      const optimistic: WordItem = {
        ...targetEdit,
        ...payload,
        updated_at: nowIso,
      };
      setWords((prev) => prev.map((w) => (w.id === targetEdit.id ? optimistic : w)));
      setNotice('已保存，正在后台同步到 Google 表格…');
      try {
        const updated = await apiUpdateWord(settings, targetEdit.id, payload);
        setWords((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
        setNotice('已更新词条并同步');
      } catch (err) {
        setWords((prev) => prev.map((w) => (w.id === targetEdit.id ? targetEdit : w)));
        setError(err instanceof Error ? `后台同步失败：${err.message}` : '后台同步失败');
      }
    } else {
      const tempId = `temp_${Date.now()}`;
      const optimistic: WordItem = {
        id: tempId,
        category: payload.category,
        es: payload.es,
        zh: payload.zh,
        note: payload.note,
        image_url: payload.image_url,
        created_at: nowIso,
        updated_at: nowIso,
        mastery: '0',
        review_count: '0',
        next_review: '',
      };
      setWords((prev) => [optimistic, ...prev]);
      setNotice('已新增，正在后台同步到 Google 表格…');
      try {
        const added = await apiAddWord(settings, payload);
        setWords((prev) => prev.map((w) => (w.id === tempId ? added : w)));
        setNotice('已新增词条并同步到 Google 表格');
      } catch (err) {
        setWords((prev) => prev.filter((w) => w.id !== tempId));
        setError(err instanceof Error ? `后台同步失败：${err.message}` : '后台同步失败');
      }
    }
  }

  async function handleDeleteWord(id: string) {
    if (!confirm('确定删除这条词汇吗？')) return;
    setError('');
    setDeletingId(id);
    try {
      await apiDeleteWord(settings, id);
      setWords((prev) => prev.filter((w) => w.id !== id));
      setNotice('已删除');
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleRate(level: '0' | '1' | '2') {
    if (!currentStudyWord) return;
    const nextCount = String((parseInt(currentStudyWord.review_count || '0', 10) || 0) + 1);
    const targetWord = currentStudyWord;
    setFlipped(false);
    setStudyIndex(pickNextStudyIndex());
    try {
      const updated = await apiUpdateWord(settings, targetWord.id, {
        mastery: level,
        review_count: nextCount,
      });
      setWords((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步复习进度失败');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const next: AppSettings = { apiUrl: formUrl.trim(), apiKey: formKey.trim() };
    saveSettings(next);
    setSettings(next);
    setNotice('设置已保存在本机');
    setError('');
    if (hasValidSettings(next)) {
      await refreshWords(next);
    }
  }

  async function handleTestConnection() {
    const target: AppSettings = { apiUrl: formUrl.trim(), apiKey: formKey.trim() };
    if (!hasValidSettings(target)) {
      setError('请先填写 Apps Script URL 和访问口令');
      return;
    }
    setTesting(true);
    setError('');
    setNotice('');
    try {
      const res = await apiPing(target);
      if (!res.ok) throw new Error(res.error || '连接失败');
      saveSettings(target);
      setSettings(target);
      setNotice(`连接成功！当前表格共有 ${res.count ?? 0} 条词汇`);
      await refreshWords(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败，请检查网址与口令');
    } finally {
      setTesting(false);
    }
  }

  const navItems: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: 'words', label: '查词', icon: BookOpen },
    { id: 'study', label: '背词', icon: Layers },
    { id: 'settings', label: '设置', icon: SettingsIcon },
  ];

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar">
        <div className="sidebar-brand">
          西语词库 <span className="app-badge">v0.8.2</span>
        </div>
        <nav className="sidebar-nav">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`sidebar-item ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          {configured ? `已同步 ${words.length} 条词汇` : '未连接 Google 表格'}
        </div>
      </aside>

      <div className="app-body">
        <header className="app-header">
          <h1 className="app-title">
            {navItems.find((n) => n.id === tab)?.label || '西语词库'}{' '}
            <span className="app-badge">v0.8.2</span>
          </h1>
          {configured && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {tab === 'words' ? (
                <button
                  className="btn"
                  onClick={() => refreshWords()}
                  disabled={loading}
                  title="刷新"
                  style={{ padding: '8px 10px' }}
                >
                  <RefreshCw size={15} />
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={goToSearch}
                  title="查词"
                  style={{ padding: '8px 10px' }}
                >
                  <Search size={15} /> 查词
                </button>
              )}
              <button
                className="btn"
                onClick={openGlobalAiChat}
                title="问 Gemini"
                style={{
                  padding: '8px 10px',
                  color: 'var(--primary)',
                  borderColor: '#99f6e4',
                  background: '#f0fdfa',
                }}
              >
                <Sparkles size={15} /> AI
              </button>
              <button
                className="btn btn-primary"
                onClick={openAddModal}
                title="新增词条"
                style={{ padding: '8px 12px' }}
              >
                <Plus size={15} /> 新增
              </button>
            </div>
          )}
        </header>

        <main className="main-content">
          {!configured && tab !== 'settings' && (
            <div className="banner">
              <span>尚未连接 Google 表格，请先到「设置」填写接口地址和口令。</span>
              <button className="btn btn-primary" onClick={() => setTab('settings')}>
                去设置
              </button>
            </div>
          )}

          {error && (
            <div className="error-box">
              <span>{error}</span>
              <button
                type="button"
                className="alert-close"
                onClick={() => setError('')}
                title="关闭"
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="ok-box">
              <span>{notice}</span>
              <button
                type="button"
                className="alert-close"
                onClick={() => setNotice('')}
                title="关闭"
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {tab === 'words' && (
            <>
              <div className="search-row">
                <div className="search-input-wrap">
                  <Search size={16} className="search-icon" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder=""
                    aria-label="搜索词库"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </div>
              </div>

              <div className="chips">
                {(['全部', '收藏', '口语', '口译'] as const).map((cat) => (
                  <button
                    key={cat}
                    className={`chip ${catFilter === cat ? 'active' : ''}`}
                    onClick={() => {
                      setCatFilter(cat);
                      setStudyIndex(0);
                    }}
                  >
                    {cat}
                    {cat === '全部'
                      ? ` (${words.length})`
                      : cat === '收藏'
                        ? ` (${words.filter((w) => favoriteSet.has(w.id)).length})`
                        : ` (${words.filter((w) => w.category === cat).length})`}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="empty-state">正在同步 Google 表格…</div>
              ) : filteredWords.length === 0 ? (
                <div className="empty-state">
                  {configured
                    ? '暂时没有匹配的词条，点右上角「新增」添加。'
                    : '连接表格后这里会显示你的词库。'}
                </div>
              ) : (
                <>
                  <div className="word-list">
                    {filteredWords.slice(0, visibleCount).map((w) => (
                      <div
                        className={`word-card ${deletingId === w.id ? 'deleting' : ''}`}
                        key={w.id}
                      >
                        <div className="word-top">
                          <div>
                            <p className="word-es">{w.es || '（无西语）'}</p>
                            <p className="word-zh">{w.zh || '（无中文）'}</p>
                          </div>
                          <span
                            className={`cat-tag ${
                              w.category === '口译' ? 'cat-interp' : 'cat-oral'
                            }`}
                          >
                            {w.category || '口语'}
                          </span>
                        </div>
                        {w.note && <p className="word-note">{w.note}</p>}
                        {w.image_url && (
                          <img
                            src={w.image_url}
                            alt={w.es || '词条配图'}
                            className="word-thumb"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onClick={() => setLightboxUrl(w.image_url!)}
                          />
                        )}
                        {(() => {
                          const isLegacyImport = w.created_at?.startsWith('2026-12-24T22:53:53');
                          const showCreated = Boolean(w.created_at && !isLegacyImport);
                          const showUpdated = Boolean(w.updated_at && w.updated_at !== w.created_at);
                          if (!showCreated && !showUpdated) return null;
                          return (
                            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 8 }}>
                              {showCreated ? `创建 ${formatShortDate(w.created_at)}` : ''}
                              {showUpdated
                                ? `${showCreated ? ' · ' : ''}修改 ${formatShortDate(w.updated_at)}`
                                : ''}
                            </div>
                          );
                        })()}
                        <div className="word-actions">
                          <button
                            className="icon-btn"
                            onClick={() => toggleFavorite(w.id)}
                            title={favoriteSet.has(w.id) ? '取消收藏' : '收藏'}
                            style={
                              favoriteSet.has(w.id)
                                ? { color: '#d97706', borderColor: '#fde68a', background: '#fffbeb' }
                                : undefined
                            }
                          >
                            <Star
                              size={13}
                              fill={favoriteSet.has(w.id) ? '#f59e0b' : 'none'}
                            />{' '}
                            {favoriteSet.has(w.id) ? '已收藏' : '收藏'}
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => openAiChat(w)}
                            title="直接问 Gemini 关于这个词"
                            style={{ color: 'var(--primary)', borderColor: '#99f6e4', background: '#f0fdfa' }}
                          >
                            <Sparkles size={13} /> 问 AI
                          </button>
                          {w.image_url && (
                            <button
                              className="icon-btn"
                              onClick={() => setLightboxUrl(w.image_url!)}
                              title="查看大图"
                            >
                              <ImageIcon size={13} /> 查看图片
                            </button>
                          )}
                          <button
                            className="icon-btn"
                            onClick={() => setRelatedTarget(w)}
                            title="查看前后记录的关联词汇"
                          >
                            <ListTree size={13} /> 关联
                          </button>
                          <button className="icon-btn" onClick={() => openEditModal(w)}>
                            <Edit3 size={13} /> 编辑
                          </button>
                          <button
                            className="icon-btn danger"
                            disabled={deletingId === w.id}
                            onClick={() => handleDeleteWord(w.id)}
                          >
                            <Trash2 size={13} /> {deletingId === w.id ? '删除中…' : '删除'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {filteredWords.length > visibleCount && (
                    <div style={{ textAlign: 'center', marginTop: 18 }}>
                      <button
                        className="btn"
                        onClick={() => setVisibleCount((c) => c + 60)}
                      >
                        加载更多（已显示 {visibleCount} / {filteredWords.length}）
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'study' && (
            <>
              <div className="study-toolbar">
                <div className="chips" style={{ marginBottom: 0 }}>
                  {(['全部', '收藏', '口语', '口译'] as const).map((cat) => (
                    <button
                      key={cat}
                      className={`chip ${catFilter === cat ? 'active' : ''}`}
                      onClick={() => {
                        setCatFilter(cat);
                        setStudyIndex(0);
                        setFlipped(false);
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className={`chip ${studyMode === 'browse' ? 'active' : ''}`}
                    onClick={() => setStudyMode((m) => (m === 'review' ? 'browse' : 'review'))}
                  >
                    {studyMode === 'browse' ? '浏览模式' : '复习模式'}
                  </button>
                  <button
                    className={`chip ${shuffleMode ? 'active' : ''}`}
                    onClick={() => setShuffleMode((m) => !m)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <Shuffle size={13} /> {shuffleMode ? '随机背词' : '顺序背词'}
                  </button>
                </div>
              </div>

              {!currentStudyWord ? (
                <div className="empty-state">当前分类还没有可背的单词。</div>
              ) : (
                <>
                  <div className="flashcard" onClick={() => setFlipped((f) => !f)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <span
                        className={`cat-tag ${
                          currentStudyWord.category === '口译' ? 'cat-interp' : 'cat-oral'
                        }`}
                      >
                        {currentStudyWord.category || '口语'}
                      </span>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(currentStudyWord.id);
                        }}
                        title={favoriteSet.has(currentStudyWord.id) ? '取消收藏' : '收藏'}
                        style={
                          favoriteSet.has(currentStudyWord.id)
                            ? { color: '#d97706', borderColor: '#fde68a', background: '#fffbeb' }
                            : undefined
                        }
                      >
                        <Star
                          size={13}
                          fill={favoriteSet.has(currentStudyWord.id) ? '#f59e0b' : 'none'}
                        />{' '}
                        {favoriteSet.has(currentStudyWord.id) ? '已收藏' : '收藏'}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(currentStudyWord);
                        }}
                        title="直接编辑当前词条"
                      >
                        <Edit3 size={13} /> 编辑
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openAiChat(currentStudyWord);
                        }}
                        title="直接问 Gemini 关于这个词"
                        style={{ color: 'var(--primary)', borderColor: '#99f6e4', background: '#f0fdfa' }}
                      >
                        <Sparkles size={13} /> 问 AI
                      </button>
                    </div>
                    <div className="flashcard-es">{currentStudyWord.es || '（无西语）'}</div>
                    {flipped ? (
                      <>
                        <div className="flashcard-zh">{currentStudyWord.zh || '（无中文）'}</div>
                        {currentStudyWord.note && (
                          <div className="flashcard-hint">{currentStudyWord.note}</div>
                        )}
                        {currentStudyWord.image_url && (
                          <img
                            src={currentStudyWord.image_url}
                            alt={currentStudyWord.es}
                            className="word-thumb"
                            referrerPolicy="no-referrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxUrl(currentStudyWord.image_url!);
                            }}
                          />
                        )}
                      </>
                    ) : (
                      <div className="flashcard-hint">点击卡片查看中文与备注</div>
                    )}
                  </div>

                  {studyMode === 'browse' ? (
                    <div style={{ display: 'flex', justifyContent: 'center', gap: 12, maxWidth: 680, margin: '0 auto' }}>
                      <button
                        className="btn"
                        style={{ flex: 1 }}
                        disabled={shuffleMode && studyHistory.length === 0}
                        onClick={() => {
                          setFlipped(false);
                          if (studyHistory.length > 0) {
                            const prevIdx = studyHistory[studyHistory.length - 1];
                            setStudyHistory((h) => h.slice(0, -1));
                            setStudyIndex(prevIdx);
                          } else {
                            setStudyIndex((i) => (i - 1 + studyPool.length) % studyPool.length);
                          }
                        }}
                      >
                        上一张
                      </button>
                      <button
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => {
                          setFlipped(false);
                          setStudyHistory((h) => [...h, studyIndex]);
                          setStudyIndex(pickNextStudyIndex());
                        }}
                      >
                        下一张
                      </button>
                    </div>
                  ) : (
                    flipped && (
                      <div className="rate-row">
                        <button className="rate-btn rate-hard" onClick={() => handleRate('0')}>
                          不认识
                        </button>
                        <button className="rate-btn rate-mid" onClick={() => handleRate('1')}>
                          模糊
                        </button>
                        <button className="rate-btn rate-easy" onClick={() => handleRate('2')}>
                          熟悉
                        </button>
                      </div>
                    )
                  )}

                  <p style={{ textAlign: 'center', fontSize: 13, color: '#6b7280', marginTop: 14 }}>
                    {studyMode === 'browse' ? '浏览模式' : '复习模式'} ·{' '}
                    {shuffleMode
                      ? `随机 · 词池共 ${studyPool.length} 条`
                      : `顺序 · 第 ${(studyIndex % studyPool.length) + 1} / ${studyPool.length} 张`}
                  </p>
                </>
              )}
            </>
          )}

          {tab === 'settings' && (
            <>
              <div className="card">
                <h3 style={{ marginTop: 0 }}>连接 Google 表格</h3>
                <p style={{ fontSize: 13, color: '#6b7280', marginTop: 0 }}>
                  这里填写的网址与口令<strong>仅保存在你当前设备的浏览器里</strong>，不会上传到 GitHub。
                </p>
                <form onSubmit={handleSaveSettings}>
                  <div className="field">
                    <label>Apps Script Web 应用 URL</label>
                    <input
                      type="url"
                      placeholder="https://script.google.com/macros/s/.../exec"
                      value={formUrl}
                      onChange={(e) => setFormUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>访问口令（API_KEY）</label>
                    <input
                      type="password"
                      placeholder="你在脚本属性中设置的 API_KEY"
                      value={formKey}
                      onChange={(e) => setFormKey(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button type="submit" className="btn btn-primary">
                      保存设置
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={handleTestConnection}
                      disabled={testing}
                    >
                      {testing ? '测试中…' : '测试连接'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="card">
                <h3 style={{ marginTop: 0 }}>「问 Gemini」快捷提问</h3>
                <p style={{ fontSize: 13, color: '#6b7280', marginTop: 0 }}>
                  每行一条，会显示在「问 Gemini」弹窗顶部的快捷按钮里（仅保存在当前设备）。
                </p>
                <div className="field">
                  <textarea
                    rows={4}
                    value={quickPromptsDraft}
                    onChange={(e) => setQuickPromptsDraft(e.target.value)}
                    placeholder="每行输入一个常用问题"
                  />
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const next = quickPromptsDraft
                        .split(/\r?\n/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const finalPrompts = next.length > 0 ? next : DEFAULT_QUICK_PROMPTS;
                      saveQuickPrompts(finalPrompts);
                      setQuickPrompts(finalPrompts);
                      setQuickPromptsDraft(finalPrompts.join('\n'));
                      setNotice('快捷提问已保存');
                    }}
                  >
                    保存快捷提问
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      saveQuickPrompts(DEFAULT_QUICK_PROMPTS);
                      setQuickPrompts(DEFAULT_QUICK_PROMPTS);
                      setQuickPromptsDraft(DEFAULT_QUICK_PROMPTS.join('\n'));
                      setNotice('已恢复默认快捷提问');
                    }}
                  >
                    恢复默认
                  </button>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      <nav className="bottom-nav">
        <div className="bottom-nav-inner three-cols">
          <button
            className={`nav-item ${tab === 'words' ? 'active' : ''}`}
            onClick={() => setTab('words')}
          >
            <BookOpen size={19} /> 查词
          </button>
          <button
            className={`nav-item ${tab === 'study' ? 'active' : ''}`}
            onClick={() => setTab('study')}
          >
            <Layers size={19} /> 背词
          </button>
          <button
            className={`nav-item ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <SettingsIcon size={19} /> 设置
          </button>
        </div>
      </nav>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} onPaste={handleModalPaste}>
            <h3>{editingWord ? '编辑词条' : '新增词条'}</h3>
            <div style={{ marginBottom: 12 }}>
              <div className="upload-actions" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={recognizing}
                  onClick={async () => {
                    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
                      setError('当前浏览器不支持读取剪贴板，请点「上传截图识别」');
                      return;
                    }
                    setError('');
                    try {
                      const items = await navigator.clipboard.read();
                      for (const item of items) {
                        const imgType = item.types.find((t) => t.startsWith('image/'));
                        if (imgType) {
                          const blob = await item.getType(imgType);
                          const ext = imgType.split('/')[1] || 'png';
                          const file = new File([blob], `ocr_${Date.now()}.${ext}`, { type: imgType });
                          await handleOcrFile(file);
                          return;
                        }
                      }
                      setError('剪贴板里没有找到图片，请先截图后再点一次');
                    } catch {
                      setError('无法读取剪贴板，请允许浏览器剪贴板权限或点「上传截图识别」');
                    }
                  }}
                  style={{
                    borderColor: 'var(--primary)',
                    color: 'var(--primary)',
                    background: '#f0fdfa',
                  }}
                >
                  <Clipboard size={15} /> {recognizing ? '识别中…' : '粘贴截图识别'}
                </button>
                <label
                  className="btn"
                  style={{
                    borderColor: 'var(--primary)',
                    color: 'var(--primary)',
                    background: '#f0fdfa',
                    cursor: recognizing ? 'not-allowed' : 'pointer',
                    opacity: recognizing ? 0.65 : 1,
                    marginBottom: 0,
                  }}
                >
                  <Sparkles size={15} /> {recognizing ? '识别中…' : '上传截图识别'}
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    disabled={recognizing}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleOcrFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {(recognizing || ocrProgress > 0) && (
                <div className="upload-progress">
                  <div className="upload-progress-label">
                    <span>{ocrStage || '正在识别…'}</span>
                    <span>{ocrProgress}%</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-bar" style={{ width: `${ocrProgress}%` }} />
                  </div>
                </div>
              )}
            </div>
            <div style={{ marginBottom: 12 }}>
              <textarea
                rows={2}
                placeholder="或直接粘贴 Gemini 的回答文本，点下方按钮自动提炼西语和中文"
                value={geminiText}
                onChange={(e) => setGeminiText(e.target.value)}
                style={{ fontSize: 13 }}
              />
              {geminiText.trim() && (
                <button
                  type="button"
                  className="btn"
                  disabled={parsingText}
                  onClick={handleParseGeminiText}
                  style={{
                    width: '100%',
                    marginTop: 6,
                    borderColor: 'var(--primary)',
                    color: 'var(--primary)',
                    background: '#f0fdfa',
                  }}
                >
                  <Sparkles size={14} />
                  {parsingText ? '正在提炼整理…' : '从 Gemini 回答自动提取西语和中文'}
                </button>
              )}
            </div>
            <form onSubmit={handleSaveWord}>
              <div className="field">
                <label>分类</label>
                <select
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value as Category })}
                >
                  <option value="口语">口语</option>
                  <option value="口译">口译</option>
                </select>
              </div>
              <div className="field">
                <label>西班牙语</label>
                <input
                  type="text"
                  placeholder="单词、短语或表达"
                  value={draft.es}
                  onChange={(e) => setDraft({ ...draft, es: e.target.value })}
                />
              </div>
              <div className="field">
                <label>中文</label>
                <input
                  type="text"
                  placeholder="对应的中文释义"
                  value={draft.zh}
                  onChange={(e) => setDraft({ ...draft, zh: e.target.value })}
                />
              </div>
              <div className="field">
                <label>备注（选填）</label>
                <textarea
                  rows={2}
                  placeholder="使用场景、例句或智利当地用法"
                  value={draft.note}
                  onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                />
              </div>
              <div className="field">
                <label>配图（选填，也支持直接按 Ctrl+V 粘贴截图）</label>
                <div className="image-upload-box">
                  <div className="upload-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={uploadingImg}
                      onClick={handlePasteButtonClick}
                    >
                      <Clipboard size={15} /> 从剪贴板粘贴
                    </button>
                    <label
                      className="btn btn-primary"
                      style={{
                        cursor: uploadingImg ? 'not-allowed' : 'pointer',
                        opacity: uploadingImg ? 0.55 : 1,
                      }}
                    >
                      <ImageIcon size={15} /> 从文件夹上传
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        disabled={uploadingImg}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleImageFile(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {(uploadingImg || (uploadProgress > 0 && uploadProgress < 100)) && (
                    <div className="upload-progress">
                      <div className="upload-progress-label">
                        <span>{uploadStage || '正在上传…'}</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-bar" style={{ width: `${uploadProgress}%` }} />
                      </div>
                    </div>
                  )}
                  {uploadSuccess && (
                    <div
                      style={{
                        color: '#065f46',
                        background: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        borderRadius: 8,
                        padding: '6px 10px',
                        marginTop: 10,
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      ✓ 图片上传成功！点下方「保存」即可写入词条
                    </div>
                  )}
                  {draft.image_url && (
                    <div className="image-upload-preview">
                      <img src={draft.image_url} alt="预览" referrerPolicy="no-referrer" />
                      <button
                        type="button"
                        className="icon-btn danger"
                        style={{ marginTop: 6 }}
                        onClick={() => {
                          setUploadSuccess(false);
                          setDraft({ ...draft, image_url: '' });
                        }}
                      >
                        <X size={12} /> 移除图片
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving || uploadingImg}>
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {relatedTarget && (
        <div className="modal-backdrop" onClick={() => setRelatedTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>关联词汇（前后记录的上下文）</h3>
            <div className="related-list">
              {relatedNeighbors.map((item) => (
                <div
                  key={item.id}
                  className={`related-item ${item.id === relatedTarget.id ? 'current' : ''}`}
                >
                  <p className="related-item-es">
                    {item.es || '（无西语）'}{' '}
                    <span
                      className={`cat-tag ${
                        item.category === '口译' ? 'cat-interp' : 'cat-oral'
                      }`}
                    >
                      {item.category || '口语'}
                    </span>
                  </p>
                  <p className="related-item-zh">{item.zh || '（无中文）'}</p>
                  {item.note && (
                    <p style={{ fontSize: 12, color: '#6b7280', margin: '4px 0 0' }}>
                      {item.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setRelatedTarget(null)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {aiWord && (
        <div className="modal-backdrop" onClick={() => setAiWord(null)}>
          <div className="modal ai-chat-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ai-chat-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={16} color="#0f766e" /> 问 Gemini
              </h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAiWord(null)}
                aria-label="关闭"
              >
                <X size={14} /> 关闭
              </button>
            </div>
            <div className="ai-chat-word">
              <strong>{aiWord.es || '（无西语）'}</strong>
              {aiWord.zh ? ` — ${aiWord.zh}` : ''}
            </div>
            {aiMessages.length === 0 && (
              <div className="ai-quick-chips">
                {aiWord.id !== '__global__' && (
                  <button
                    type="button"
                    className="chip"
                    disabled={aiLoading}
                    onClick={() =>
                      sendAiMessage('帮我深入聊聊这个词，可以讲讲用法、搭配、近义词辨析或有趣的小知识。')
                    }
                    style={{
                      color: 'var(--primary)',
                      borderColor: '#99f6e4',
                      background: '#f0fdfa',
                    }}
                  >
                    ✨ 深入聊聊这个词
                  </button>
                )}
                {suggestingPrompts ? (
                  <span style={{ fontSize: 12, color: '#6b7280', alignSelf: 'center' }}>
                    正在生成推荐问题…
                  </span>
                ) : (
                  (aiWord.id !== '__global__' && suggestedPrompts.length > 0
                    ? suggestedPrompts
                    : quickPrompts
                  ).map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="chip"
                      disabled={aiLoading}
                      onClick={() => sendAiMessage(q)}
                    >
                      {q}
                    </button>
                  ))
                )}
              </div>
            )}
            {aiError && <div className="error-box" style={{ marginBottom: 8 }}>{aiError}</div>}
            <div className="ai-chat-messages">
              {aiMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#9ca3af', fontSize: 13, padding: '24px 0' }}>
                  点上方快捷问题，或直接输入你想问的
                </div>
              ) : (
                aiMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`ai-bubble ${m.role === 'user' ? 'ai-bubble-user' : 'ai-bubble-model'}`}
                  >
                    {m.role === 'model' ? renderMarkdownText(m.text) : m.text}
                  </div>
                ))
              )}
              {aiLoading && (
                <div className="ai-bubble ai-bubble-model" style={{ color: '#6b7280' }}>
                  Gemini 正在思考…
                </div>
              )}
            </div>
            <form
              className="ai-chat-input-row"
              onSubmit={(e) => {
                e.preventDefault();
                sendAiMessage();
              }}
            >
              <input
                type="text"
                placeholder="继续追问这个词…"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                disabled={aiLoading}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={aiLoading || !aiInput.trim()}
                style={{ flexShrink: 0 }}
              >
                发送
              </button>
            </form>
          </div>
        </div>
      )}

      {lightboxUrl && (
        <div className="image-lightbox" onClick={() => setLightboxUrl('')}>
          <img src={lightboxUrl} alt="大图预览" />
        </div>
      )}
    </div>
  );
}
