/**
 * Best Invitation — Bikin Event Spesial Terindah
 * Backend Google Apps Script untuk login, kuota server, undangan,
 * RSVP, ucapan, dan permintaan donasi.
 *
 * Spreadsheet: Database Best Invitation
 * Deploy sebagai Web App: Execute as Me, Who has access: Anyone.
 * Frontend mengirim POST JSON sebagai text/plain agar tidak memicu
 * CORS preflight yang tidak ditangani Apps Script.
 */

var SPREADSHEET_ID = '16jMBqQznwtBc8dOiNwcAR0VBxYC8LABhnSrV8kqN7BM';
var FREE_QUOTA = 15;
var DONATION_AMOUNT = 100000;
var DONATION_QUOTA = 30;
var SESSION_DAYS = 30;
var PASSWORD_ITERATIONS = 5000;

var SHEET_HEADERS = {
  Pengguna: [
    'id_pengguna', 'nama', 'email', 'whatsapp', 'username',
    'password_hash', 'password_salt', 'kuota_gratis',
    'undangan_terpakai', 'sisa_kuota', 'status', 'tanggal_daftar',
    'terakhir_login', 'catatan', 'session_token_hash', 'session_expiry'
  ],
  Undangan: [
    'id_undangan', 'id_pengguna', 'jenis_pesta', 'judul', 'nama_utama',
    'nama_kedua', 'tanggal_acara', 'jam_acara', 'tempat', 'alamat',
    'tautan_maps', 'tautan_undangan', 'tema', 'status', 'tanggal_dibuat',
    'tanggal_diubah', 'data_json'
  ],
  Tamu_RSVP: [
    'id_rsvp', 'id_undangan', 'nama_tamu', 'whatsapp', 'jumlah_tamu',
    'kehadiran', 'pesan', 'waktu_kirim'
  ],
  Ucapan: [
    'id_ucapan', 'id_undangan', 'nama', 'ucapan', 'waktu_kirim',
    'status_tampil'
  ],
  Donasi: [
    'id_donasi', 'id_pengguna', 'nama', 'nominal', 'kanal',
    'status_verifikasi', 'waktu_donasi', 'catatan', 'whatsapp_pembuat',
    'bukti_donasi', 'status_persetujuan', 'kuota_tambahan',
    'disetujui_oleh', 'tanggal_persetujuan'
  ],
  Pengaturan: ['kunci', 'nilai', 'keterangan']
};

/** Jalankan sekali dari editor Apps Script untuk membuat/memastikan tab & kolom. */
function setupBestInvitation() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureWorkbook_();
    ensureSettings_();
    return 'Best Invitation backend siap.';
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({
    ok: true,
    service: 'Best Invitation',
    tagline: 'Bikin Event Spesial Terindah',
    freeQuota: FREE_QUOTA,
    donationAmount: DONATION_AMOUNT,
    donationQuota: DONATION_QUOTA
  });
}

function doPost(e) {
  try {
    var body = parseBody_(e);
    var action = String(body.action || '').trim();
    if (action === 'register') return json_(register_(body));
    if (action === 'login') return json_(login_(body));
    if (action === 'logout') return json_(logout_(body));
    if (action === 'me' || action === 'quota') return json_(me_(body));
    if (action === 'consume' || action === 'record_invitation') {
      return json_(consumeInvitation_(body));
    }
    if (action === 'rsvp') return json_(createRsvp_(body));
    if (action === 'list_rsvp' || action === 'my_rsvps') return json_(listRsvps_(body));
    if (action === 'wish') return json_(createWish_(body));
    if (action === 'donation_request') return json_(createDonationRequest_(body));
    return json_({ok: false, error: 'Aksi tidak dikenal.'});
  } catch (err) {
    return json_({ok: false, error: safeError_(err)});
  }
}

/* ================= Akun & sesi ================= */

function register_(body) {
  var nama = cleanText_(body.nama, 100);
  var whatsapp = normalizeWhatsapp_(body.whatsapp);
  var password = String(body.password || '');
  if (!nama) throw new Error('Nama wajib diisi.');
  if (!whatsapp) throw new Error('Nomor WhatsApp tidak valid.');
  validatePassword_(password);

  return withLock_(function() {
    ensureWorkbook_();
    var users = readTable_('Pengguna');
    var existing = findUserByWhatsapp_(users, whatsapp);
    if (existing) {
      throw new Error('Nomor WhatsApp sudah terdaftar. Silakan masuk.');
    }

    var now = new Date();
    var salt = randomToken_();
    var token = randomToken_() + randomToken_();
    var user = {
      id_pengguna: Utilities.getUuid(),
      nama: nama,
      email: cleanText_(body.email, 150),
      whatsapp: whatsapp,
      username: whatsapp,
      password_hash: hashPassword_(password, salt),
      password_salt: salt,
      kuota_gratis: FREE_QUOTA,
      undangan_terpakai: 0,
      sisa_kuota: FREE_QUOTA,
      status: 'Aktif',
      tanggal_daftar: now,
      terakhir_login: now,
      catatan: '',
      session_token_hash: hashToken_(token),
      session_expiry: new Date(now.getTime() + SESSION_DAYS * 86400000)
    };
    appendObject_('Pengguna', user);
    return authResponse_(user, token);
  });
}

function login_(body) {
  var whatsapp = normalizeWhatsapp_(body.whatsapp);
  var password = String(body.password || '');
  if (!whatsapp || !password) {
    throw new Error('Nomor WhatsApp dan kata sandi wajib diisi.');
  }
  checkLoginRateLimit_(whatsapp);

  return withLock_(function() {
    ensureWorkbook_();
    var users = readTable_('Pengguna');
    var found = findUserByWhatsapp_(users, whatsapp);
    if (!found || !found.row.password_salt ||
        !constantTimeEqual_(
          String(found.row.password_hash || ''),
          hashPassword_(password, String(found.row.password_salt)))) {
      recordLoginFailure_(whatsapp);
      throw new Error('Nomor WhatsApp atau kata sandi salah.');
    }
    if (String(found.row.status || 'Aktif').toLowerCase() === 'nonaktif') {
      throw new Error('Akun dinonaktifkan. Hubungi Bang Best.');
    }

    clearLoginFailures_(whatsapp);
    var now = new Date();
    var token = randomToken_() + randomToken_();
    updateObject_('Pengguna', found.rowNumber, {
      session_token_hash: hashToken_(token),
      session_expiry: new Date(now.getTime() + SESSION_DAYS * 86400000),
      terakhir_login: now
    });
    found.row.terakhir_login = now;
    return authResponse_(found.row, token);
  });
}

function logout_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAuth_(body.token);
    updateObject_('Pengguna', auth.rowNumber, {
      session_token_hash: '',
      session_expiry: ''
    });
    return {ok: true, message: 'Sudah keluar.'};
  });
}

function me_(body) {
  ensureWorkbook_();
  var auth = requireAuth_(body.token);
  return {
    ok: true,
    user: publicUser_(auth.row),
    quota: quotaForUser_(auth.row)
  };
}

function authResponse_(user, token) {
  return {
    ok: true,
    token: token,
    user: publicUser_(user),
    quota: quotaForUser_(user)
  };
}

function publicUser_(user) {
  return {
    id: String(user.id_pengguna || ''),
    nama: String(user.nama || ''),
    whatsapp: String(user.whatsapp || '')
  };
}

function requireAuth_(token) {
  token = String(token || '').trim();
  if (!token) throw new Error('Silakan masuk terlebih dahulu.');
  var users = readTable_('Pengguna');
  var tokenHash = hashToken_(token);
  for (var i = 0; i < users.rows.length; i++) {
    var row = users.rows[i];
    if (constantTimeEqual_(String(row.session_token_hash || ''), tokenHash)) {
      var expiry = parseDate_(row.session_expiry);
      if (!expiry || expiry.getTime() <= Date.now()) {
        throw new Error('Sesi sudah berakhir. Silakan masuk lagi.');
      }
      if (String(row.status || 'Aktif').toLowerCase() === 'nonaktif') {
        throw new Error('Akun dinonaktifkan. Hubungi Bang Best.');
      }
      return {row: row, rowNumber: users.rowNumbers[i]};
    }
  }
  throw new Error('Sesi tidak valid. Silakan masuk lagi.');
}

/* ================= Kuota & undangan ================= */

/**
 * Logika murni kuota agar mudah diuji:
 * total = 15 + kuota_tambahan seluruh donasi Disetujui.
 * Donasi disetujui tanpa kuota_tambahan dihitung 30.
 */
function calculateQuota_(used, approvedDonationQuotas) {
  var extra = 0;
  (approvedDonationQuotas || []).forEach(function(value) {
    var n = Number(value);
    extra += isFinite(n) && n > 0 ? Math.floor(n) : DONATION_QUOTA;
  });
  var total = FREE_QUOTA + extra;
  var usedNumber = Math.max(0, Math.floor(Number(used) || 0));
  return {
    free: FREE_QUOTA,
    extra: extra,
    total: total,
    used: usedNumber,
    remaining: Math.max(0, total - usedNumber)
  };
}

function quotaForUser_(user) {
  var invitations = readTable_('Undangan').rows.filter(function(row) {
    return String(row.id_pengguna || '') === String(user.id_pengguna || '');
  });
  var recordedUsed = Math.max(0, Math.floor(Number(user.undangan_terpakai) || 0));
  // Jumlah baris undangan ikut dipakai agar hitungan tidak mundur bila
  // kolom undangan_terpakai tidak sengaja terhapus/diubah lebih kecil.
  var used = Math.max(recordedUsed, invitations.length);

  var userWhatsapp = normalizeWhatsapp_(user.whatsapp);
  var approved = readTable_('Donasi').rows.filter(function(row) {
    var sameUser =
      String(row.id_pengguna || '') === String(user.id_pengguna || '') ||
      (userWhatsapp && normalizeWhatsapp_(row.whatsapp_pembuat) === userWhatsapp);
    var status = String(
      row.status_persetujuan || row.status_verifikasi || ''
    ).trim().toLowerCase();
    return sameUser && status === 'disetujui';
  }).map(function(row) {
    return row.kuota_tambahan;
  });

  return calculateQuota_(used, approved);
}

/**
 * Mencatat satu undangan selesai sekaligus memakai satu kuota.
 * Seluruh cek + tulis berada dalam satu LockService agar dua permintaan
 * bersamaan tidak bisa memakai kuota terakhir yang sama.
 */
function consumeInvitation_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAuth_(body.token);
    var quota = quotaForUser_(auth.row);
    if (quota.remaining <= 0) {
      return {
        ok: false,
        code: 'QUOTA_EXHAUSTED',
        error: 'Kuota undangan habis. Donasi Rp100.000 untuk 1-30 undangan tambahan, berlaku kelipatan, lalu kirim bukti lewat WhatsApp ke Bang Best untuk persetujuan.',
        quota: quota
      };
    }

    var inv = body.invitation || {};
    var now = new Date();
    var invitation = {
      id_undangan: Utilities.getUuid(),
      id_pengguna: auth.row.id_pengguna,
      jenis_pesta: cleanText_(inv.jenis_pesta || inv.type, 80),
      judul: cleanText_(inv.judul || inv.title, 200),
      nama_utama: cleanText_(inv.nama_utama || inv.mainName, 150),
      nama_kedua: cleanText_(inv.nama_kedua || inv.secondName, 150),
      tanggal_acara: cleanText_(inv.tanggal_acara || inv.event1Date, 40),
      jam_acara: cleanText_(inv.jam_acara || inv.event1Time, 40),
      tempat: cleanText_(inv.tempat || inv.event1Place, 200),
      alamat: cleanText_(inv.alamat || inv.event1Address, 500),
      tautan_maps: safeHttps_(inv.tautan_maps || inv.event1Maps),
      tautan_undangan: safeHttps_(inv.tautan_undangan || inv.url),
      tema: cleanText_(inv.tema || inv.theme, 80),
      status: 'Selesai',
      tanggal_dibuat: now,
      tanggal_diubah: now,
      data_json: cleanJson_(inv.data_json || inv.data || inv)
    };
    appendObject_('Undangan', invitation);

    var newUsed = quota.used + 1;
    var newQuota = {
      free: FREE_QUOTA,
      extra: quota.extra,
      total: quota.total,
      used: newUsed,
      remaining: Math.max(0, quota.total - newUsed)
    };
    updateObject_('Pengguna', auth.rowNumber, {
      undangan_terpakai: newUsed,
      sisa_kuota: newQuota.remaining
    });

    return {
      ok: true,
      invitationId: invitation.id_undangan,
      quota: newQuota,
      message: 'Satu undangan tercatat. Sisa kuota: ' + newQuota.remaining + '.'
    };
  });
}

/* ================= RSVP, ucapan, donasi ================= */

function createRsvp_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var invitationId = requireInvitation_(body.id_undangan || body.invitationId);
    var nama = cleanText_(body.nama_tamu || body.nama, 120);
    if (!nama) throw new Error('Nama tamu wajib diisi.');
    var row = {
      id_rsvp: Utilities.getUuid(),
      id_undangan: invitationId,
      nama_tamu: nama,
      whatsapp: normalizeWhatsapp_(body.whatsapp) || cleanText_(body.whatsapp, 30),
      jumlah_tamu: clampInt_(body.jumlah_tamu || body.jumlah, 1, 100, 1),
      kehadiran: normalizeAttendance_(body.kehadiran),
      pesan: cleanText_(body.pesan, 1000),
      waktu_kirim: new Date()
    };
    appendObject_('Tamu_RSVP', row);
    return {ok: true, id: row.id_rsvp, message: 'RSVP tersimpan.'};
  });
}


function normalizeAttendance_(value) {
  var text = String(value || '').trim().toLowerCase();
  if (text.indexOf('tidak') !== -1 || text.indexOf('absen') !== -1 ||
      text.indexOf('berhalangan') !== -1) return 'Tidak Hadir';
  if (text.indexOf('ragu') !== -1 || text.indexOf('mungkin') !== -1 ||
      text.indexOf('belum') !== -1) return 'Ragu';
  if (text.indexOf('hadir') !== -1 || text === 'ya' || text === 'datang') {
    return 'Hadir';
  }
  return 'Ragu';
}

function summarizeRsvps_(guests) {
  var summary = {
    totalResponses: 0,
    attendingPeople: 0,
    attendingResponses: 0,
    notAttendingResponses: 0,
    notAttendingPeople: 0,
    unsureResponses: 0,
    unsurePeople: 0
  };
  (guests || []).forEach(function(guest) {
    var count = clampInt_(guest.jumlah_tamu, 1, 100, 1);
    var status = normalizeAttendance_(guest.kehadiran);
    summary.totalResponses += 1;
    if (status === 'Hadir') {
      summary.attendingResponses += 1;
      summary.attendingPeople += count;
    } else if (status === 'Tidak Hadir') {
      summary.notAttendingResponses += 1;
      summary.notAttendingPeople += count;
    } else {
      summary.unsureResponses += 1;
      summary.unsurePeople += count;
    }
  });
  return summary;
}

/**
 * Daftar RSVP hanya untuk undangan milik pengguna yang login.
 * Token menentukan pemilik; ID pengguna dari frontend tidak dipercaya.
 */
function listRsvps_(body) {
  ensureWorkbook_();
  var auth = requireAuth_(body.token);
  var ownerId = String(auth.row.id_pengguna || '');
  var invitations = {};
  readTable_('Undangan').rows.forEach(function(row) {
    if (String(row.id_pengguna || '') === ownerId) {
      invitations[String(row.id_undangan || '')] = {
        id: String(row.id_undangan || ''),
        judul: String(row.judul || ''),
        jenis_pesta: String(row.jenis_pesta || ''),
        nama_utama: String(row.nama_utama || ''),
        nama_kedua: String(row.nama_kedua || '')
      };
    }
  });

  var guests = readTable_('Tamu_RSVP').rows.filter(function(row) {
    return Object.prototype.hasOwnProperty.call(
      invitations, String(row.id_undangan || ''));
  }).map(function(row) {
    var invitation = invitations[String(row.id_undangan || '')];
    var sentAt = parseDate_(row.waktu_kirim);
    return {
      id: String(row.id_rsvp || ''),
      invitationId: invitation.id,
      invitationTitle: invitation.judul ||
        [invitation.nama_utama, invitation.nama_kedua].filter(Boolean).join(' & '),
      nama_tamu: String(row.nama_tamu || ''),
      whatsapp: String(row.whatsapp || ''),
      jumlah_tamu: clampInt_(row.jumlah_tamu, 1, 100, 1),
      kehadiran: normalizeAttendance_(row.kehadiran),
      pesan: String(row.pesan || ''),
      waktu_kirim: sentAt ? sentAt.toISOString() : String(row.waktu_kirim || '')
    };
  }).sort(function(a, b) {
    return String(b.waktu_kirim).localeCompare(String(a.waktu_kirim));
  }).slice(0, 1000);

  return {
    ok: true,
    guests: guests,
    summary: summarizeRsvps_(guests)
  };
}

function createWish_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var invitationId = requireInvitation_(body.id_undangan || body.invitationId);
    var nama = cleanText_(body.nama, 120);
    var ucapan = cleanText_(body.ucapan || body.pesan, 1000);
    if (!nama || !ucapan) throw new Error('Nama dan ucapan wajib diisi.');
    var row = {
      id_ucapan: Utilities.getUuid(),
      id_undangan: invitationId,
      nama: nama,
      ucapan: ucapan,
      waktu_kirim: new Date(),
      status_tampil: 'Tampil'
    };
    appendObject_('Ucapan', row);
    return {ok: true, id: row.id_ucapan, message: 'Ucapan tersimpan.'};
  });
}

function createDonationRequest_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAuth_(body.token);
    var nominal = Math.floor(Number(body.nominal) || DONATION_AMOUNT);
    if (nominal < DONATION_AMOUNT || nominal % DONATION_AMOUNT !== 0) {
      throw new Error('Nominal donasi harus Rp100.000 atau kelipatannya.');
    }
    var packages = nominal / DONATION_AMOUNT;
    var row = {
      id_donasi: Utilities.getUuid(),
      id_pengguna: auth.row.id_pengguna,
      nama: auth.row.nama,
      nominal: nominal,
      kanal: cleanText_(body.kanal, 100) || 'Bank Best',
      status_verifikasi: 'Menunggu Persetujuan',
      waktu_donasi: new Date(),
      catatan: cleanText_(body.catatan, 500),
      whatsapp_pembuat: auth.row.whatsapp,
      bukti_donasi: 'Dikirim lewat WhatsApp ke Bang Best',
      status_persetujuan: 'Menunggu Persetujuan',
      kuota_tambahan: packages * DONATION_QUOTA,
      disetujui_oleh: '',
      tanggal_persetujuan: ''
    };
    appendObject_('Donasi', row);
    return {
      ok: true,
      id: row.id_donasi,
      quota: quotaForUser_(auth.row),
      message: 'Permintaan donasi tercatat. Kirim bukti lewat WhatsApp ke Bang Best; kuota bertambah sesudah Bang Best mengubah status menjadi Disetujui di spreadsheet.'
    };
  });
}

function requireInvitation_(id) {
  id = String(id || '').trim();
  if (!id) throw new Error('ID undangan wajib diisi.');
  var found = readTable_('Undangan').rows.some(function(row) {
    return String(row.id_undangan || '') === id;
  });
  if (!found) throw new Error('Undangan tidak ditemukan.');
  return id;
}

/* ================= Spreadsheet helpers ================= */

function ensureWorkbook_() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  Object.keys(SHEET_HEADERS).forEach(function(name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    ensureHeaders_(sheet, SHEET_HEADERS[name]);
  });
  return ss;
}

function ensureHeaders_(sheet, required) {
  var lastColumn = Math.max(sheet.getLastColumn(), 1);
  var existing = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(v) { return String(v || '').trim(); });
  if (existing.join('') === '') {
    sheet.getRange(1, 1, 1, required.length).setValues([required]);
    sheet.setFrozenRows(1);
    return required.slice();
  }
  var missing = required.filter(function(h) {
    return existing.indexOf(h) === -1;
  });
  if (missing.length) {
    sheet.getRange(1, existing.length + 1, 1, missing.length)
      .setValues([missing]);
    existing = existing.concat(missing);
  }
  sheet.setFrozenRows(1);
  return existing;
}

function ensureSettings_() {
  var rows = readTable_('Pengaturan').rows;
  var existing = {};
  rows.forEach(function(row) { existing[String(row.kunci || '')] = true; });
  [
    ['kuota_gratis', FREE_QUOTA, '15 undangan pertama gratis per akun'],
    ['nominal_donasi', DONATION_AMOUNT, 'Rp100.000 untuk 1-30 undangan tambahan, berlaku kelipatan'],
    ['kuota_tambahan_per_donasi', DONATION_QUOTA, 'Satu donasi disetujui membuka 30 undangan tambahan'],
    ['bukti_donasi', 'WhatsApp ke Bang Best', 'Pembuat mengirim bukti donasi lewat WhatsApp'],
    ['persetujuan', 'Bang Best', 'Ubah status_persetujuan tab Donasi menjadi Disetujui']
  ].forEach(function(item) {
    if (!existing[item[0]]) {
      appendObject_('Pengaturan', {
        kunci: item[0], nilai: item[1], keterangan: item[2]
      });
    }
  });
}

function sheetAndHeaders_(name) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  var headers = ensureHeaders_(sheet, SHEET_HEADERS[name]);
  return {sheet: sheet, headers: headers};
}

function readTable_(name) {
  var info = sheetAndHeaders_(name);
  var lastRow = info.sheet.getLastRow();
  if (lastRow < 2) return {headers: info.headers, rows: [], rowNumbers: []};
  var values = info.sheet
    .getRange(2, 1, lastRow - 1, info.headers.length)
    .getValues();
  var rows = [];
  var rowNumbers = [];
  values.forEach(function(valuesRow, index) {
    if (valuesRow.join('') === '') return;
    var row = {};
    info.headers.forEach(function(header, col) {
      row[header] = valuesRow[col];
    });
    rows.push(row);
    rowNumbers.push(index + 2);
  });
  return {headers: info.headers, rows: rows, rowNumbers: rowNumbers};
}

function appendObject_(name, object) {
  var info = sheetAndHeaders_(name);
  var row = info.headers.map(function(header) {
    return cellValue_(object[header]);
  });
  info.sheet.appendRow(row);
}

function updateObject_(name, rowNumber, patch) {
  var info = sheetAndHeaders_(name);
  Object.keys(patch).forEach(function(key) {
    var col = info.headers.indexOf(key) + 1;
    if (col > 0) {
      info.sheet.getRange(rowNumber, col).setValue(cellValue_(patch[key]));
    }
  });
}

function cellValue_(value) {
  if (value == null) return '';
  if (value instanceof Date || typeof value === 'number' ||
      typeof value === 'boolean') return value;
  var text = String(value);
  // Cegah formula injection saat teks pengguna dibuka di spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) return "'" + text;
  return text;
}

function findUserByWhatsapp_(table, whatsapp) {
  for (var i = 0; i < table.rows.length; i++) {
    if (normalizeWhatsapp_(table.rows[i].whatsapp) === whatsapp) {
      return {row: table.rows[i], rowNumber: table.rowNumbers[i]};
    }
  }
  return null;
}

/* ================= Keamanan & validasi ================= */

function validatePassword_(password) {
  if (password.length < 8) {
    throw new Error('Kata sandi minimal 8 karakter.');
  }
  if (password.length > 128) {
    throw new Error('Kata sandi maksimal 128 karakter.');
  }
}

function hashPassword_(password, salt) {
  var value = salt + '|' + password;
  for (var i = 0; i < PASSWORD_ITERATIONS; i++) {
    value = sha256Hex_(value + '|' + salt);
  }
  return value;
}

function hashToken_(token) {
  return sha256Hex_('best-invitation-session|' + token);
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  );
  return bytes.map(function(b) {
    var v = b < 0 ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function randomToken_() {
  return Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '');
}

function constantTimeEqual_(a, b) {
  a = String(a || '');
  b = String(b || '');
  var diff = a.length ^ b.length;
  var len = Math.max(a.length, b.length);
  for (var i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function checkLoginRateLimit_(whatsapp) {
  var cache = CacheService.getScriptCache();
  var count = Number(cache.get('login-fail-' + whatsapp) || 0);
  if (count >= 5) {
    throw new Error('Terlalu banyak percobaan masuk. Coba lagi 15 menit lagi.');
  }
}

function recordLoginFailure_(whatsapp) {
  var cache = CacheService.getScriptCache();
  var key = 'login-fail-' + whatsapp;
  var count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), 900);
}

function clearLoginFailures_(whatsapp) {
  CacheService.getScriptCache().remove('login-fail-' + whatsapp);
}

function normalizeWhatsapp_(value) {
  var digits = String(value || '').replace(/\D/g, '');
  if (digits.indexOf('0') === 0) digits = '62' + digits.slice(1);
  if (!/^62\d{8,13}$/.test(digits)) return '';
  return digits;
}

function cleanText_(value, maxLength) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength || 500);
}

function cleanJson_(value) {
  try {
    return JSON.stringify(value || {}).slice(0, 45000);
  } catch (e) {
    return '{}';
  }
}

function safeHttps_(value) {
  var text = cleanText_(value, 1000);
  return /^https:\/\//i.test(text) ? text : '';
}

function clampInt_(value, min, max, fallback) {
  var n = Math.floor(Number(value));
  if (!isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseDate_(value) {
  if (value instanceof Date) return value;
  var date = new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    throw new Error('Data permintaan kosong.');
  }
  var body = JSON.parse(e.postData.contents);
  if (!body || typeof body !== 'object') {
    throw new Error('Data permintaan tidak valid.');
  }
  return body;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function safeError_(err) {
  var message = err && err.message ? String(err.message) : 'Terjadi kesalahan.';
  // Jangan bocorkan detail internal/stack ke frontend.
  if (message.length > 300) message = message.slice(0, 300);
  return message;
}

function json_(object) {
  return ContentService
    .createTextOutput(JSON.stringify(object))
    .setMimeType(ContentService.MimeType.JSON);
}
