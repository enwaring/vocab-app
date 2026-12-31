/**
 * 背单词应用 - Google Apps Script 中转接口 (v0.4.0)
 *
 * 部署前请在 Apps Script 的「项目设置 -> 脚本属性」中添加：
 *   API_KEY = 你自定义的访问口令
 *
 * 升级说明（v0.4.0 新增图片上传）：
 *   粘贴更新后，请点击「部署 -> 管理部署 -> 编辑 -> 版本选“新版本” -> 部署」。
 *   首次上传图片时会自动在 Google Drive 创建「西语词库_图片」文件夹。
 */

const SHEET_NAME = 'words';
const IMAGE_FOLDER_NAME = '西语词库_图片';
const HEADERS = [
  'id',
  'category',     // 分类：口语 / 口译
  'es',           // 西班牙语
  'zh',           // 中文
  'note',         // 备注（选填）
  'created_at',   // 创建时间 ISO
  'updated_at',   // 更新时间 ISO
  'mastery',      // 掌握度（0=新词, 1=模糊, 2=熟悉）
  'review_count', // 复习次数
  'next_review',  // 下次复习时间（预留）
  'image_url'     // 配图链接（Google Drive）
];

function getApiKey_() {
  return PropertiesService.getScriptProperties().getProperty('API_KEY') || '';
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyKey_(providedKey) {
  const expected = getApiKey_();
  if (!expected) {
    return { ok: false, error: '服务端未配置 API_KEY（请在脚本属性中设置）' };
  }
  if (!providedKey || String(providedKey) !== String(expected)) {
    return { ok: false, error: '访问口令错误 (unauthorized)' };
  }
  return { ok: true };
}

function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    return sheet;
  }
  // Ensure newly added columns (like image_url) exist on existing sheets
  const currentLastCol = Math.max(1, sheet.getLastColumn());
  const currentHeaders = sheet.getRange(1, 1, 1, currentLastCol).getValues()[0];
  HEADERS.forEach((h, idx) => {
    if (currentHeaders.length <= idx || String(currentHeaders[idx]).trim() !== h) {
      if (currentHeaders.length <= idx) {
        sheet.getRange(1, idx + 1).setValue(h);
      }
    }
  });
  return sheet;
}

function getOrCreateImageFolder_() {
  const props = PropertiesService.getScriptProperties();
  const cachedId = props.getProperty('IMAGE_FOLDER_ID');
  if (cachedId) {
    try {
      const folder = DriveApp.getFolderById(cachedId);
      if (!folder.isTrashed()) return folder;
    } catch (e) {
      // Folder deleted or inaccessible; recreate below
    }
  }
  const existing = DriveApp.getFoldersByName(IMAGE_FOLDER_NAME);
  if (existing.hasNext()) {
    const folder = existing.next();
    props.setProperty('IMAGE_FOLDER_ID', folder.getId());
    return folder;
  }
  const created = DriveApp.createFolder(IMAGE_FOLDER_NAME);
  props.setProperty('IMAGE_FOLDER_ID', created.getId());
  return created;
}

function rowToObject_(row) {
  const obj = {};
  HEADERS.forEach((h, i) => {
    obj[h] = row[i] !== undefined && row[i] !== null ? String(row[i]) : '';
  });
  return obj;
}

function getAllWords_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  return values.map(rowToObject_);
}

function findRowIndexById_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      return i + 2;
    }
  }
  return -1;
}

function callGeminiWithFallback_(payload) {
  const props = PropertiesService.getScriptProperties();
  const primaryKey = props.getProperty('GEMINI_API_KEY') || '';
  const backupKey = props.getProperty('GEMINI_API_KEY_BACKUP') || '';
  const keys = [primaryKey, backupKey].filter(Boolean);
  if (keys.length === 0) {
    return { ok: false, error: '服务端未配置 GEMINI_API_KEY（请在脚本属性中设置）' };
  }

  let lastError = '';
  for (let i = 0; i < keys.length; i++) {
    const endpoint =
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' +
      encodeURIComponent(keys[i]);
    const resp = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = resp.getResponseCode();
    const rawText = resp.getContentText();
    if (code >= 200 && code < 300) {
      return { ok: true, rawText: rawText, usedBackup: i > 0 };
    }
    lastError = 'Gemini 接口返回错误 (' + code + '): ' + rawText.slice(0, 200);
    // Only fall back to backup key on rate limit (429) or temporary overload (503)
    if (code !== 429 && code !== 503) {
      break;
    }
  }
  return { ok: false, error: lastError };
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  const auth = verifyKey_(params.key);
  if (!auth.ok) return jsonResponse_(auth);

  const action = params.action || 'list';
  const sheet = getOrCreateSheet_();

  if (action === 'ping') {
    return jsonResponse_({
      ok: true,
      message: '连接成功',
      count: Math.max(0, sheet.getLastRow() - 1)
    });
  }

  if (action === 'list') {
    let words = getAllWords_(sheet);
    const category = (params.category || '').trim();
    if (category && category !== '全部') {
      words = words.filter(w => w.category === category);
    }
    return jsonResponse_({ ok: true, words: words });
  }

  return jsonResponse_({ ok: false, error: '未知操作: ' + action });
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonResponse_({ ok: false, error: '请求体 JSON 格式错误' });
  }

  const auth = verifyKey_(body.key);
  if (!auth.ok) return jsonResponse_(auth);

  const action = body.action || '';
  const now = new Date().toISOString();

  if (action === 'upload_image') {
    const base64Data = String(body.data || '');
    const mimeType = String(body.mimeType || 'image/jpeg');
    const fileName = String(body.fileName || ('vocab_' + Date.now() + '.jpg'));
    if (!base64Data) {
      return jsonResponse_({ ok: false, error: '未收到图片数据' });
    }
    const cleanBase64 = base64Data.indexOf(',') !== -1 ? base64Data.split(',')[1] : base64Data;
    const blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mimeType, fileName);
    const folder = getOrCreateImageFolder_();
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const fileId = file.getId();
    // lh3 thumbnail endpoint renders reliably inside <img> tags
    const imageUrl = 'https://lh3.googleusercontent.com/d/' + fileId;
    return jsonResponse_({
      ok: true,
      fileId: fileId,
      imageUrl: imageUrl,
      folderName: IMAGE_FOLDER_NAME
    });
  }

  if (action === 'ocr_word') {
    const geminiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    if (!geminiKey) {
      return jsonResponse_({ ok: false, error: '服务端未配置 GEMINI_API_KEY（请在脚本属性中设置）' });
    }
    const base64Data = String(body.data || '');
    const mimeType = String(body.mimeType || 'image/jpeg');
    if (!base64Data) {
      return jsonResponse_({ ok: false, error: '未收到截图数据' });
    }
    const cleanBase64 = base64Data.indexOf(',') !== -1 ? base64Data.split(',')[1] : base64Data;
    const prompt =
      '这是一张西班牙语查词软件的截图（例如西语助手）。请忽略屏幕键盘和其他无关的联想词条，只提取搜索框正在查询的那个主词条及其对应的释义，并判断它更适合放进哪个分类：' +
      '“口译”（工程、建筑、医疗、法律、商务、项目、正式专业术语）或“口语”（日常生活对话、俚语、智利口语、常用生活表达）。' +
      '请严格只返回一段 JSON 对象，不要包含 Markdown 代码块或任何多余文字，格式为：' +
      '{"es":"西语单词或短语","zh":"中文释义（保留词性如 m./f./adj./v.）","category":"口语或口译"}';

    const payload = {
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: cleanBase64 } }
          ]
        }
      ]
    };

    try {
      const callRes = callGeminiWithFallback_(payload);
      if (!callRes.ok) {
        return jsonResponse_({ ok: false, error: callRes.error });
      }
      const parsed = JSON.parse(callRes.rawText);
      const text =
        parsed &&
        parsed.candidates &&
        parsed.candidates[0] &&
        parsed.candidates[0].content &&
        parsed.candidates[0].content.parts &&
        parsed.candidates[0].content.parts[0] &&
        parsed.candidates[0].content.parts[0].text
          ? String(parsed.candidates[0].content.parts[0].text)
          : '';
      const cleanedJson = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const result = JSON.parse(cleanedJson);
      const cat = String(result.category || '').trim() === '口译' ? '口译' : '口语';
      return jsonResponse_({
        ok: true,
        es: String(result.es || '').trim(),
        zh: String(result.zh || '').trim(),
        category: cat
      });
    } catch (err) {
      return jsonResponse_({ ok: false, error: '识图解析失败: ' + String(err) });
    }
  }

  if (action === 'parse_gemini_text') {
    const geminiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    if (!geminiKey) {
      return jsonResponse_({ ok: false, error: '服务端未配置 GEMINI_API_KEY（请在脚本属性中设置）' });
    }
    const rawInput = String(body.text || '').trim();
    if (!rawInput) {
      return jsonResponse_({ ok: false, error: '未收到文本内容' });
    }
    const prompt =
      '以下是一段来自 Gemini 的西班牙语词汇/表达解答文本。请从中提炼出最核心、简洁的词条信息（去除寒暄、废话、Markdown 星号和多余排版），并判断它更适合放进哪个分类：' +
      '“口译”（工程、建筑、医疗、法律、商务、项目、正式专业术语）或“口语”（日常生活对话、俚语、智利口语、常用生活表达）。' +
      '请严格只返回一段 JSON 对象，不要包含 Markdown 代码块或任何多余文字，格式为：' +
      '{"es":"核心西班牙语单词或表达","zh":"简洁准确的中文释义（可保留词性或智利当地用法要点）","category":"口语或口译"}\n\n' +
      rawInput;

    const payload = {
      contents: [
        {
          parts: [
            { text: prompt }
          ]
        }
      ]
    };

    try {
      const callRes = callGeminiWithFallback_(payload);
      if (!callRes.ok) {
        return jsonResponse_({ ok: false, error: callRes.error });
      }
      const parsed = JSON.parse(callRes.rawText);
      const text =
        parsed &&
        parsed.candidates &&
        parsed.candidates[0] &&
        parsed.candidates[0].content &&
        parsed.candidates[0].content.parts &&
        parsed.candidates[0].content.parts[0] &&
        parsed.candidates[0].content.parts[0].text
          ? String(parsed.candidates[0].content.parts[0].text)
          : '';
      const cleanedJson = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const result = JSON.parse(cleanedJson);
      const cat = String(result.category || '').trim() === '口译' ? '口译' : '口语';
      return jsonResponse_({
        ok: true,
        es: String(result.es || '').trim(),
        zh: String(result.zh || '').trim(),
        category: cat
      });
    } catch (err) {
      return jsonResponse_({ ok: false, error: '文本提取失败: ' + String(err) });
    }
  }

  if (action === 'ask_gemini') {
    const geminiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    if (!geminiKey) {
      return jsonResponse_({ ok: false, error: '服务端未配置 GEMINI_API_KEY（请在脚本属性中设置）' });
    }
    const word = body.word || {};
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length === 0) {
      return jsonResponse_({ ok: false, error: '请输入要提问的内容' });
    }
    const systemText =
      '你是一个简洁实用的西班牙语学习助手，用户目前在智利工作生活，主要涉及：1) 智利特许经营医院 EPC 项目（MOP、监理 Inspección Fiscal、合同、土建、机电、医疗设备、口译）；2) 智利当地日常口语。' +
      '请围绕当前词条直接、清晰地回答用户的问题，贴近智利当地真实用法，避免寒暄和冗长套话。' +
      (word.category ? '\n当前分类：' + String(word.category) : '') +
      (word.es ? '\n西班牙语：' + String(word.es) : '') +
      (word.zh ? '\n中文释义：' + String(word.zh) : '') +
      (word.note ? '\n用户备注：' + String(word.note) : '');

    const contents = messages.map(function (m) {
      return {
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.text || '') }]
      };
    });

    const payload = {
      system_instruction: {
        parts: [{ text: systemText }]
      },
      contents: contents
    };

    try {
      const callRes = callGeminiWithFallback_(payload);
      if (!callRes.ok) {
        return jsonResponse_({ ok: false, error: callRes.error });
      }
      const parsed = JSON.parse(callRes.rawText);
      const reply =
        parsed &&
        parsed.candidates &&
        parsed.candidates[0] &&
        parsed.candidates[0].content &&
        parsed.candidates[0].content.parts &&
        parsed.candidates[0].content.parts[0] &&
        parsed.candidates[0].content.parts[0].text
          ? String(parsed.candidates[0].content.parts[0].text).trim()
          : '';
      return jsonResponse_({ ok: true, reply: reply });
    } catch (err) {
      return jsonResponse_({ ok: false, error: '请求 Gemini 失败: ' + String(err) });
    }
  }

  if (action === 'suggest_prompts') {
    const geminiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    if (!geminiKey) {
      return jsonResponse_({ ok: false, error: '服务端未配置 GEMINI_API_KEY（请在脚本属性中设置）' });
    }
    const word = body.word || {};
    const isInterp = String(word.category || '') === '口译';
    const prompt =
      '请你根据下面这条西班牙语词条本身，提出 2 个自然、有意思、不生硬的短问题（每个 8~18 个字）。\n' +
      (isInterp
        ? '这是一个「口译/专业」词条：只有当它本身确实和工程、合同、医疗、建筑相关时，才可以结合智利特许经营医院 EPC 项目场景；同时优先考虑同近义词/易混淆词辨析。\n'
        : '这是一个「口语/生活」词条：严禁硬扯到工地、EPC、监理或医院项目！请围绕“同近义词或易混淆词辨析”、“智利生活中的地道用法”或“有趣的文化/词源小知识”来出题。\n') +
      '请严格只返回一个 JSON 字符串数组（恰好 2 个问题），不要包含 Markdown 代码块或任何多余文字，例如：["问题1？","问题2？"]\n\n' +
      '分类：' + String(word.category || '口语') + '\n' +
      '西语：' + String(word.es || '') + '\n' +
      '中文：' + String(word.zh || '') + '\n' +
      (word.note ? '备注：' + String(word.note) : '');

    const payload = {
      contents: [{ parts: [{ text: prompt }] }]
    };

    try {
      const callRes = callGeminiWithFallback_(payload);
      if (!callRes.ok) {
        return jsonResponse_({ ok: false, error: callRes.error });
      }
      const parsed = JSON.parse(callRes.rawText);
      const text =
        parsed &&
        parsed.candidates &&
        parsed.candidates[0] &&
        parsed.candidates[0].content &&
        parsed.candidates[0].content.parts &&
        parsed.candidates[0].content.parts[0] &&
        parsed.candidates[0].content.parts[0].text
          ? String(parsed.candidates[0].content.parts[0].text)
          : '';
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const arr = JSON.parse(cleaned);
      const prompts = Array.isArray(arr)
        ? arr.map(function (s) { return String(s || '').trim(); }).filter(Boolean).slice(0, 2)
        : [];
      return jsonResponse_({ ok: true, prompts: prompts });
    } catch (err) {
      return jsonResponse_({ ok: false, error: '生成推荐问题失败: ' + String(err) });
    }
  }

  const sheet = getOrCreateSheet_();

  if (action === 'add') {
    const item = {
      id: Utilities.getUuid(),
      category: String(body.category || '口语').trim(),
      es: String(body.es || '').trim(),
      zh: String(body.zh || '').trim(),
      note: String(body.note || '').trim(),
      created_at: now,
      updated_at: now,
      mastery: '0',
      review_count: '0',
      next_review: '',
      image_url: String(body.image_url || '').trim()
    };
    if (!item.es && !item.zh) {
      return jsonResponse_({ ok: false, error: '西语和中文不能同时为空' });
    }
    sheet.appendRow(HEADERS.map(h => item[h]));
    return jsonResponse_({ ok: true, word: item });
  }

  if (action === 'update') {
    const rowIdx = findRowIndexById_(sheet, body.id);
    if (rowIdx === -1) {
      return jsonResponse_({ ok: false, error: '未找到该词条' });
    }
    const existing = rowToObject_(sheet.getRange(rowIdx, 1, 1, HEADERS.length).getValues()[0]);
    const updated = {
      id: existing.id,
      category: body.category !== undefined ? String(body.category).trim() : existing.category,
      es: body.es !== undefined ? String(body.es).trim() : existing.es,
      zh: body.zh !== undefined ? String(body.zh).trim() : existing.zh,
      note: body.note !== undefined ? String(body.note).trim() : existing.note,
      created_at: existing.created_at,
      updated_at: now,
      mastery: body.mastery !== undefined ? String(body.mastery) : existing.mastery,
      review_count: body.review_count !== undefined ? String(body.review_count) : existing.review_count,
      next_review: body.next_review !== undefined ? String(body.next_review) : existing.next_review,
      image_url: body.image_url !== undefined ? String(body.image_url).trim() : existing.image_url
    };
    sheet.getRange(rowIdx, 1, 1, HEADERS.length).setValues([HEADERS.map(h => updated[h])]);
    return jsonResponse_({ ok: true, word: updated });
  }

  if (action === 'delete') {
    const rowIdx = findRowIndexById_(sheet, body.id);
    if (rowIdx === -1) {
      return jsonResponse_({ ok: false, error: '未找到该词条' });
    }
    sheet.deleteRow(rowIdx);
    return jsonResponse_({ ok: true, deleted: body.id });
  }

  return jsonResponse_({ ok: false, error: '未知操作: ' + action });
}

/**
 * 首次授权辅助函数：在顶部下拉框选择 initDrive 并点「运行」，
 * 用于提前触发 Google Drive 权限授权并创建「西语词库_图片」文件夹。
 */
function initDrive() {
  const folder = getOrCreateImageFolder_();
  Logger.log('已就绪，图片文件夹：' + folder.getName());
}
