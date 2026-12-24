import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  apiAddWord,
  apiBatchAdd,
  apiDeleteWord,
  apiListWords,
  apiPing,
  apiUpdateWord,
} from './lib/api';
import { parseImportText } from './lib/importParser';
import { hasValidSettings, loadSettings, saveSettings } from './lib/storage';
import { AppSettings, Category, DraftWord, WordItem } from './types';

type Tab = 'words' | 'study' | 'import' | 'settings';

export default function App() {
  const [tab, setTab] = useState<Tab>('words');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [words, setWords] = useState<WordItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [catFilter, setCatFilter] = useState<'全部' | Category>('全部');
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
  });
  const [saving, setSaving] = useState(false);

  // Study state
  const [studyIndex, setStudyIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Import state
  const [importCategory, setImportCategory] = useState<Category>('口译');
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);

  // Settings form state
  const [formUrl, setFormUrl] = useState(settings.apiUrl);
  const [formKey, setFormKey] = useState(settings.apiKey);
  const [testing, setTesting] = useState(false);

  const configured = hasValidSettings(settings);

  async function refreshWords(targetSettings = settings) {
    if (!hasValidSettings(targetSettings)) return;
    setLoading(true);
    setError('');
    try {
      const list = await apiListWords(targetSettings);
      setWords(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载词库失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (configured) {
      refreshWords(settings);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredWords = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return words.filter((w) => {
      if (catFilter !== '全部' && w.category !== catFilter) return false;
      if (!q) return true;
      return (
        w.es.toLowerCase().includes(q) ||
        w.zh.toLowerCase().includes(q) ||
        w.note.toLowerCase().includes(q)
      );
    });
  }, [words, deferredQuery, catFilter]);

  const studyPool = useMemo(() => {
    const pool = catFilter === '全部' ? words : words.filter((w) => w.category === catFilter);
    return pool;
  }, [words, catFilter]);

  const currentStudyWord = studyPool.length > 0 ? studyPool[studyIndex % studyPool.length] : null;

  const parsedPreview = useMemo(
    () => parseImportText(importText, importCategory),
    [importText, importCategory],
  );

  function openAddModal() {
    setEditingWord(null);
    setDraft({ category: catFilter === '口译' ? '口译' : '口语', es: '', zh: '', note: '' });
    setModalOpen(true);
  }

  function openEditModal(item: WordItem) {
    setEditingWord(item);
    setDraft({
      category: item.category === '口译' ? '口译' : '口语',
      es: item.es,
      zh: item.zh,
      note: item.note,
    });
    setModalOpen(true);
  }

  async function handleSaveWord(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.es.trim() && !draft.zh.trim()) {
      setError('西语和中文不能同时为空');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingWord) {
        const updated = await apiUpdateWord(settings, editingWord.id, draft);
        setWords((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
        setNotice('已更新词条');
      } else {
        const added = await apiAddWord(settings, draft);
        setWords((prev) => [added, ...prev]);
        setNotice('已新增词条并同步到 Google 表格');
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteWord(id: string) {
    if (!confirm('确定删除这条词汇吗？')) return;
    setError('');
    try {
      await apiDeleteWord(settings, id);
      setWords((prev) => prev.filter((w) => w.id !== id));
      setNotice('已删除');
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function handleRate(level: '0' | '1' | '2') {
    if (!currentStudyWord) return;
    const nextCount = String((parseInt(currentStudyWord.review_count || '0', 10) || 0) + 1);
    setFlipped(false);
    setStudyIndex((i) => i + 1);
    try {
      const updated = await apiUpdateWord(settings, currentStudyWord.id, {
        mastery: level,
        review_count: nextCount,
      });
      setWords((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步复习进度失败');
    }
  }

  async function handleBatchImport() {
    if (parsedPreview.length === 0) return;
    setImporting(true);
    setError('');
    setNotice('');
    try {
      const count = await apiBatchAdd(settings, parsedPreview);
      setNotice(`成功导入 ${count} 条词汇！`);
      setImportText('');
      await refreshWords(settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量导入失败');
    } finally {
      setImporting(false);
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
    { id: 'import', label: '导入', icon: Upload },
    { id: 'settings', label: '设置', icon: SettingsIcon },
  ];

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar">
        <div className="sidebar-brand">
          西语词库 <span className="app-badge">v0.3.2</span>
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
            <span className="app-badge">v0.3.2</span>
          </h1>
          {tab === 'words' && configured && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn"
                onClick={() => refreshWords()}
                disabled={loading}
                title="刷新"
              >
                <RefreshCw size={15} />
              </button>
              <button className="btn btn-primary" onClick={openAddModal}>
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

        {error && <div className="error-box">{error}</div>}
        {notice && <div className="ok-box">{notice}</div>}

        {tab === 'words' && (
          <>
            <div className="search-row">
              <div className="search-input-wrap">
                <Search size={16} className="search-icon" />
                <input
                  type="text"
                  placeholder="搜索西语、中文或备注..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="chips">
              {(['全部', '口语', '口译'] as const).map((cat) => (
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
                    : ` (${words.filter((w) => w.category === cat).length})`}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="empty-state">正在同步 Google 表格…</div>
            ) : filteredWords.length === 0 ? (
              <div className="empty-state">
                {configured ? '暂时没有匹配的词条，点右上角「新增」或去「导入」添加。' : '连接表格后这里会显示你的词库。'}
              </div>
            ) : (
              <>
                <div className="word-list">
                  {filteredWords.slice(0, visibleCount).map((w) => (
                    <div className="word-card" key={w.id}>
                      <div className="word-top">
                        <div>
                          <p className="word-es">{w.es || '（无西语）'}</p>
                          <p className="word-zh">{w.zh || '（无中文）'}</p>
                        </div>
                        <span
                          className={`cat-tag ${w.category === '口译' ? 'cat-interp' : 'cat-oral'}`}
                        >
                          {w.category || '口语'}
                        </span>
                      </div>
                      {w.note && <p className="word-note">{w.note}</p>}
                      <div className="word-actions">
                        <button className="icon-btn" onClick={() => openEditModal(w)}>
                          <Edit3 size={13} /> 编辑
                        </button>
                        <button className="icon-btn danger" onClick={() => handleDeleteWord(w.id)}>
                          <Trash2 size={13} /> 删除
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
            <div className="chips">
              {(['全部', '口语', '口译'] as const).map((cat) => (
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

            {!currentStudyWord ? (
              <div className="empty-state">当前分类还没有可背的单词。</div>
            ) : (
              <>
                <div className="flashcard" onClick={() => setFlipped((f) => !f)}>
                  <span
                    className={`cat-tag ${
                      currentStudyWord.category === '口译' ? 'cat-interp' : 'cat-oral'
                    }`}
                  >
                    {currentStudyWord.category || '口语'}
                  </span>
                  <div className="flashcard-es">{currentStudyWord.es || '（无西语）'}</div>
                  {flipped ? (
                    <>
                      <div className="flashcard-zh">{currentStudyWord.zh || '（无中文）'}</div>
                      {currentStudyWord.note && (
                        <div className="flashcard-hint">{currentStudyWord.note}</div>
                      )}
                    </>
                  ) : (
                    <div className="flashcard-hint">点击卡片查看中文与备注</div>
                  )}
                </div>

                {flipped && (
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
                )}

                <p style={{ textAlign: 'center', fontSize: 13, color: '#6b7280', marginTop: 14 }}>
                  第 {(studyIndex % studyPool.length) + 1} / {studyPool.length} 张
                </p>
              </>
            )}
          </>
        )}

        {tab === 'import' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>批量导入老表格数据</h3>
            <p style={{ fontSize: 13, color: '#6b7280', marginTop: 0 }}>
              可直接从 Google 表格复制多行粘贴：<strong>「口译」</strong>（制表符分列：西语 / 中文 / 备注）会自动按列对应；
              <strong>「口语」</strong>（西语和中文混在一格）会自动拆分并预览。
            </p>
            <div className="field">
              <label>导入分类</label>
              <select
                value={importCategory}
                onChange={(e) => setImportCategory(e.target.value as Category)}
              >
                <option value="口译">口译</option>
                <option value="口语">口语</option>
              </select>
            </div>
            <div className="field">
              <label>粘贴内容（每行一条）</label>
              <textarea
                rows={7}
                placeholder={'例如：\ncachai\t懂了吗\t智利常用口语\n或混写：\npucha 真可惜'}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
            </div>
            <button
              className="btn btn-primary"
              disabled={!configured || parsedPreview.length === 0 || importing}
              onClick={handleBatchImport}
            >
              <Upload size={15} /> {importing ? '正在导入…' : `确认导入 (${parsedPreview.length} 条)`}
            </button>

            {parsedPreview.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table className="preview-table">
                  <thead>
                    <tr>
                      <th>西语</th>
                      <th>中文</th>
                      <th>备注</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedPreview.slice(0, 20).map((item, idx) => (
                      <tr key={idx}>
                        <td>{item.es}</td>
                        <td>{item.zh}</td>
                        <td>{item.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedPreview.length > 20 && (
                  <p style={{ fontSize: 12, color: '#6b7280' }}>
                    仅预览前 20 条，实际会导入全部 {parsedPreview.length} 条。
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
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
        )}
        </main>
      </div>

      <nav className="bottom-nav">
        <div className="bottom-nav-inner">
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
            className={`nav-item ${tab === 'import' ? 'active' : ''}`}
            onClick={() => setTab('import')}
          >
            <Upload size={19} /> 导入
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
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{editingWord ? '编辑词条' : '新增词条'}</h3>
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
              <div className="modal-footer">
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
