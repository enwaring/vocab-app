/**
 * 背单词应用 - Google Apps Script 中转接口 (v0.2.0)
 *
 * 部署前请在 Apps Script 的「项目设置 -> 脚本属性」中添加：
 *   API_KEY = 你自定义的访问口令
 *
 * 表格会自动创建名为 "words" 的工作表并写入表头。
 */

const SHEET_NAME = 'words';
const HEADERS = [
  'id',
  'category',     // 分类：口语 / 口译
  'es',           // 西班牙语
  'zh',           // 中文
  'note',         // 备注（选填）
  'created_at',   // 创建时间 ISO
  'updated_at',   // 更新时间 ISO
  'mastery',      // 掌握度（预留：0=新词, 1=模糊, 2=熟悉）
  'review_count', // 复习次数（预留）
  'next_review'   // 下次复习时间（预留）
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
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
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
      return i + 2; // 1-indexed sheet row
    }
  }
  return -1;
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
    const q = (params.q || '').trim().toLowerCase();

    if (category && category !== '全部') {
      words = words.filter(w => w.category === category);
    }
    if (q) {
      words = words.filter(w =>
        w.es.toLowerCase().includes(q) ||
        w.zh.toLowerCase().includes(q) ||
        w.note.toLowerCase().includes(q)
      );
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
  const sheet = getOrCreateSheet_();
  const now = new Date().toISOString();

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
      next_review: ''
    };
    if (!item.es && !item.zh) {
      return jsonResponse_({ ok: false, error: '西语和中文不能同时为空' });
    }
    sheet.appendRow(HEADERS.map(h => item[h]));
    return jsonResponse_({ ok: true, word: item });
  }

  if (action === 'batch_add') {
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return jsonResponse_({ ok: false, error: '没有可导入的数据' });
    }
    const rows = items.map(raw => [
      Utilities.getUuid(),
      String(raw.category || '口语').trim(),
      String(raw.es || '').trim(),
      String(raw.zh || '').trim(),
      String(raw.note || '').trim(),
      now,
      now,
      '0',
      '0',
      ''
    ]);
    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rows.length, HEADERS.length).setValues(rows);
    return jsonResponse_({ ok: true, imported: rows.length });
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
      next_review: body.next_review !== undefined ? String(body.next_review) : existing.next_review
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
