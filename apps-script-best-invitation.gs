/**
 * Best Invitation — Bikin Event Spesial Terindah
 * Backend Google Apps Script untuk login, kuota server, draf edit
 * per pengguna di tab Draf, undangan, RSVP, ucapan, dan donasi.
 *
 * Administrator (Bang Best): pengguna dengan status "Administrator" di tab
 * Pengguna berkuota tanpa batas dan bisa memakai action admin_*.
 * Aktivasi akun Bang Best (pemilik spreadsheet, dari editor Apps Script):
 *   1. Bang Best daftar dulu di web Best Invitation memakai nomor
 *      WhatsApp-nya dan kata sandi pilihannya sendiri.
 *   2. Di editor Apps Script jalankan: setupAdminBestInvitation('08xxxxxxxxxx')
 *      dengan nomor WhatsApp yang sama. Fungsi menandai akun itu
 *      Administrator. Alternatif: ubah manual kolom status tab Pengguna
 *      menjadi Administrator.
 *   3. Bang Best keluar lalu masuk lagi di web; panel Administrator muncul.
 * Kata sandi tidak pernah ditanam di kode.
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
    'tanggal_diubah', 'data_json', 'data_json_2', 'data_json_3',
    'data_json_4', 'data_json_5', 'data_json_6', 'slug'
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
  Pengaturan: ['kunci', 'nilai', 'keterangan'],
  Draf: [
    'id_pengguna', 'data_json', 'data_json_2', 'data_json_3',
    'data_json_4', 'data_json_5', 'data_json_6', 'tanggal_diubah',
    'diubah_client'
  ]
};

/** Jalankan sekali dari editor Apps Script untuk membuat/memastikan tab & kolom. */
function setupBestInvitation() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureWorkbook_();
    ensureSettings_();
    var filled = backfillInvitationSlugs_();
    return 'Best Invitation backend siap.' +
      (filled ? ' ' + filled + ' undangan lama diberi nama tautan cantik.' : '');
  } finally {
    lock.releaseLock();
  }
}

/**
 * Jadikan akun nomor WhatsApp tertentu Administrator (kuota tanpa batas).
 * Hanya bisa dijalankan pemilik spreadsheet dari editor Apps Script;
 * tidak tersedia lewat Web App. Akun harus sudah terdaftar di web.
 * Contoh: setupAdminBestInvitation('081234567890')
 */
function setupAdminBestInvitation(whatsapp) {
  var normalized = normalizeWhatsapp_(whatsapp);
  if (!normalized) {
    throw new Error('Nomor WhatsApp tidak valid. Contoh: setupAdminBestInvitation(\'081234567890\')');
  }
  return withLock_(function() {
    ensureWorkbook_();
    var users = readTable_('Pengguna');
    var found = findUserByWhatsapp_(users, normalized);
    if (!found) {
      throw new Error('Akun nomor WhatsApp itu belum terdaftar. Daftar dulu di web Best Invitation, lalu jalankan fungsi ini lagi.');
    }
    updateObject_('Pengguna', found.rowNumber, {
      status: 'Administrator',
      sisa_kuota: 'Tanpa batas',
      catatan: 'Administrator Best Invitation (Bang Best) - kuota tanpa batas'
    });
    return 'Akun ' + String(found.row.nama || normalized) +
      ' (' + normalized + ') sekarang Administrator Best Invitation, kuota tanpa batas. Keluar lalu masuk lagi di web agar panel Administrator muncul.';
  });
}

/** Alias berbahasa Indonesia untuk setupAdminBestInvitation(whatsapp). */
function jadikanAdministratorBangBest(whatsapp) {
  return setupAdminBestInvitation(whatsapp);
}

function doGet() {
  return json_({
    ok: true,
    service: 'Best Invitation',
    tagline: 'Bikin Event Spesial Terindah',
    freeQuota: FREE_QUOTA,
    donationAmount: DONATION_AMOUNT,
    donationQuota: DONATION_QUOTA,
    draft: true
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
    if (action === 'save_draft') return json_(saveDraft_(body));
    if (action === 'load_draft') return json_(loadDraft_(body));
    if (action === 'consume' || action === 'record_invitation') {
      return json_(consumeInvitation_(body));
    }
    if (action === 'get_invitation') return json_(getInvitation_(body));
    if (action === 'update_invitation') {
      return json_(updateInvitation_(body));
    }
    if (action === 'rsvp') return json_(createRsvp_(body));
    if (action === 'list_rsvp' || action === 'my_rsvps') return json_(listRsvps_(body));
    if (action === 'wish') return json_(createWish_(body));
    if (action === 'donation_request') return json_(createDonationRequest_(body));
    if (action === 'admin_dashboard') return json_(adminDashboard_(body));
    if (action === 'admin_approve_donation') {
      return json_(adminApproveDonation_(body));
    }
    if (action === 'admin_set_user_status') {
      return json_(adminSetUserStatus_(body));
    }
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

function isAdmin_(user) {
  return String((user && user.status) || '').trim().toLowerCase() ===
    'administrator';
}

function publicUser_(user) {
  var admin = isAdmin_(user);
  return {
    id: String(user.id_pengguna || ''),
    nama: String(user.nama || ''),
    whatsapp: String(user.whatsapp || ''),
    status: String(user.status || 'Aktif'),
    role: admin ? 'Administrator' : 'Pembuat',
    isAdmin: admin
  };
}

function requireAdmin_(token) {
  var auth = requireAuth_(token);
  if (!isAdmin_(auth.row)) {
    throw new Error('Hanya Administrator Best Invitation yang bisa memakai fitur ini.');
  }
  return auth;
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


/* ================= Draf edit per pengguna =================
 * Satu baris tab Draf per pengguna. Draf hanya simpanan editan agar
 * pembuat bisa pindah komputer: tidak mencatat undangan, tidak memakai
 * kuota, dan tidak mengubah undangan tercatat. Field melewati whitelist
 * undangan ditambah penanda undangan tercatat (id/slug) agar tautan
 * bagikan tidak hilang saat pindah komputer. Token, kata sandi, dan
 * daftar tamu pembuat (nama + nomor WhatsApp tamu) tidak disimpan.
 */
function sanitizeDraftData_(raw) {
  var data = sanitizeInvitationData_(raw);
  if (raw && typeof raw === 'object') {
    ['invitationId', 'invitationSlug', 'customSlug'].forEach(function(key) {
      if (typeof raw[key] === 'string') data[key] = cleanText_(raw[key], 200);
    });
  }
  return data;
}

function draftDataPatch_(raw) {
  var data = sanitizeDraftData_(raw);
  var text = JSON.stringify(data);
  while (text.length > 240000 && data.uploadedGallery &&
         data.uploadedGallery.length) {
    data.uploadedGallery.pop();
    text = JSON.stringify(data);
  }
  if (text.length > 240000 && data.uploadedPhoto) {
    delete data.uploadedPhoto;
    text = JSON.stringify(data);
  }
  if (text.length > 240000) {
    delete data.wishes;
    text = JSON.stringify(data);
  }
  if (text.length > 240000) text = '{}';
  var patch = {};
  ['data_json', 'data_json_2', 'data_json_3', 'data_json_4',
   'data_json_5', 'data_json_6'].forEach(function(column, index) {
    patch[column] = text.slice(index * 40000, (index + 1) * 40000);
  });
  return patch;
}

function readDraftData_(row) {
  var text = ['data_json', 'data_json_2', 'data_json_3', 'data_json_4',
    'data_json_5', 'data_json_6'].map(function(column) {
    return String(row[column] || '');
  }).join('');
  var data = {};
  try { data = JSON.parse(text || '{}'); } catch (e) { data = {}; }
  return sanitizeDraftData_(data);
}

function findDraft_(userId) {
  var table = readTable_('Draf');
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].id_pengguna || '') === String(userId || '')) {
      return {row: table.rows[i], rowNumber: table.rowNumbers[i]};
    }
  }
  return null;
}

function draftClientTime_(value, fallback) {
  var date = parseDate_(value);
  if (!date) return fallback;
  // Jam perangkat yang jauh di masa depan tidak boleh mengunci draf.
  var maxTime = Date.now() + 5 * 60 * 1000;
  return new Date(Math.min(date.getTime(), maxTime));
}

function draftResponse_(row) {
  var clientDate = parseDate_(row.diubah_client);
  var serverDate = parseDate_(row.tanggal_diubah);
  return {
    data: readDraftData_(row),
    updatedAt: (clientDate || serverDate || new Date(0)).toISOString(),
    serverUpdatedAt: serverDate ? serverDate.toISOString() : ''
  };
}

function saveDraft_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAuth_(body.token);
    var now = new Date();
    var clientDate = draftClientTime_(
      body.clientUpdatedAt || body.updatedAt, now);
    var found = findDraft_(auth.row.id_pengguna);
    if (found && body.force !== true) {
      var existingClientDate = parseDate_(found.row.diubah_client);
      if (existingClientDate &&
          existingClientDate.getTime() > clientDate.getTime()) {
        return {
          ok: false,
          code: 'DRAFT_OLDER',
          error: 'Draf di Spreadsheet lebih baru daripada editan ini.',
          draft: draftResponse_(found.row)
        };
      }
    }
    var patch = draftDataPatch_(body.draft || body.data || body.state || {});
    patch.tanggal_diubah = now;
    patch.diubah_client = clientDate.toISOString();
    if (found) {
      updateObject_('Draf', found.rowNumber, patch);
    } else {
      patch.id_pengguna = auth.row.id_pengguna;
      appendObject_('Draf', patch);
    }
    return {
      ok: true,
      updatedAt: clientDate.toISOString(),
      serverUpdatedAt: now.toISOString(),
      message: 'Draf tersimpan di Google Spreadsheet.'
    };
  });
}

function loadDraft_(body) {
  ensureWorkbook_();
  var auth = requireAuth_(body.token);
  var found = findDraft_(auth.row.id_pengguna);
  if (!found) return {ok: true, draft: null};
  return {ok: true, draft: draftResponse_(found.row)};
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

  var quota = calculateQuota_(used, approved);
  if (isAdmin_(user)) {
    // Tanpa batas: remaining/total null agar aman di JSON (bukan Infinity).
    quota.unlimited = true;
    quota.total = null;
    quota.remaining = null;
  } else {
    quota.unlimited = false;
  }
  return quota;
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
    if (!quota.unlimited && quota.remaining <= 0) {
      return {
        ok: false,
        code: 'QUOTA_EXHAUSTED',
        error: 'Kuota undangan habis. Donasi Rp100.000 untuk 1-30 undangan tambahan, berlaku kelipatan, lalu kirim bukti lewat WhatsApp ke Bang Best untuk persetujuan.',
        quota: quota
      };
    }

    var inv = body.invitation || {};
    var mainName = cleanText_(inv.nama_utama || inv.mainName, 150);
    var secondName = cleanText_(inv.nama_kedua || inv.secondName, 150);
    // Nama tautan cantik: pilihan pembuat harus valid & belum dipakai;
    // kosong berarti dibuat otomatis dari nama, bentrok ditambah angka.
    var slug = resolveNewSlug_(inv.slug || body.slug, mainName, secondName);
    var now = new Date();
    var invitation = {
      id_undangan: Utilities.getUuid(),
      id_pengguna: auth.row.id_pengguna,
      jenis_pesta: cleanText_(inv.jenis_pesta || inv.type, 80),
      judul: cleanText_(inv.judul || inv.title, 200),
      nama_utama: mainName,
      nama_kedua: secondName,
      tanggal_acara: cleanText_(inv.tanggal_acara || inv.event1Date, 40),
      jam_acara: cleanText_(inv.jam_acara || inv.event1Time, 40),
      tempat: cleanText_(inv.tempat || inv.event1Place, 200),
      alamat: cleanText_(inv.alamat || inv.event1Address, 500),
      tautan_maps: safeHttps_(inv.tautan_maps || inv.event1Maps),
      tautan_undangan: prettyShareUrl_(slug),
      tema: cleanText_(inv.tema || inv.theme, 80),
      slug: slug,
      status: 'Selesai',
      tanggal_dibuat: now,
      tanggal_diubah: now,
      data_json: ''
    };
    var dataPatch = invitationDataPatch_(inv.data || inv.state || inv);
    Object.keys(dataPatch).forEach(function(key) {
      invitation[key] = dataPatch[key];
    });
    appendObject_('Undangan', invitation);

    var newUsed = quota.used + 1;
    var newQuota = quota.unlimited ? {
      free: FREE_QUOTA,
      extra: quota.extra,
      total: null,
      used: newUsed,
      remaining: null,
      unlimited: true
    } : {
      free: FREE_QUOTA,
      extra: quota.extra,
      total: quota.total,
      used: newUsed,
      remaining: Math.max(0, quota.total - newUsed),
      unlimited: false
    };
    updateObject_('Pengguna', auth.rowNumber, {
      undangan_terpakai: newUsed,
      sisa_kuota: quota.unlimited ? 'Tanpa batas' : newQuota.remaining
    });

    return {
      ok: true,
      invitationId: invitation.id_undangan,
      slug: slug,
      shareUrl: prettyShareUrl_(slug),
      quota: newQuota,
      message: quota.unlimited
        ? 'Satu undangan tercatat. Administrator: kuota tanpa batas.'
        : 'Satu undangan tercatat. Sisa kuota: ' + newQuota.remaining + '.'
    };
  });
}


/* ===== Bagikan undangan: data publik & pembaruan pemilik ===== */

/**
 * Whitelist field state undangan yang aman dibagikan ke tamu.
 * Token, kata sandi, daftar tamu pembuat (nama+nomor WhatsApp tamu),
 * dan field lain di luar daftar ini tidak pernah disimpan/dikembalikan.
 */
var INVITATION_DATA_FIELDS = [
  'type', 'theme', 'font', 'guestName', 'coverTitle', 'mainName',
  'secondName', 'profileTitle', 'mainInfo', 'secondInfo', 'salam',
  'introText', 'quote', 'quoteSource', 'closingText', 'familyName',
  'event1Title', 'event1Date', 'event1Time', 'event1End', 'event1Place',
  'event1Address', 'event1Maps', 'event2Title', 'event2Date', 'event2Time',
  'event2End', 'event2Place', 'event2Address', 'event2Maps', 'photoUrl',
  'galleryUrls', 'musicUrl', 'whatsapp', 'bankName', 'accountNumber',
  'accountName', 'giftAddress'
];

function sanitizeInvitationData_(raw) {
  var data = {};
  if (!raw || typeof raw !== 'object') return data;
  INVITATION_DATA_FIELDS.forEach(function(key) {
    if (typeof raw[key] === 'string') data[key] = cleanText_(raw[key], 4000);
  });
  ['showSecond', 'showEvent2'].forEach(function(key) {
    if (typeof raw[key] === 'boolean') data[key] = raw[key];
  });
  if (raw.show && typeof raw.show === 'object') {
    data.show = {};
    ['quote', 'profile', 'countdown', 'event', 'gallery', 'rsvp', 'wishes',
     'gift'].forEach(function(key) {
      if (typeof raw.show[key] === 'boolean') data.show[key] = raw.show[key];
    });
  }
  ['photoUrl', 'musicUrl', 'event1Maps', 'event2Maps'].forEach(function(key) {
    if (data[key] && !/^https:\/\//i.test(data[key])) data[key] = '';
  });
  if (typeof raw.uploadedPhoto === 'string' &&
      raw.uploadedPhoto.indexOf('data:image/') === 0) {
    data.uploadedPhoto = raw.uploadedPhoto;
  }
  if (Array.isArray(raw.uploadedGallery)) {
    data.uploadedGallery = raw.uploadedGallery.filter(function(item) {
      return typeof item === 'string' &&
        (item.indexOf('data:image/') === 0 || /^https:\/\//i.test(item));
    }).slice(0, 12);
  }
  if (Array.isArray(raw.wishes)) {
    data.wishes = raw.wishes.filter(function(w) {
      return w && typeof w.name === 'string' &&
        typeof w.message === 'string';
    }).slice(0, 100).map(function(w) {
      return {name: cleanText_(w.name, 80), message: cleanText_(w.message, 500)};
    });
  }
  return data;
}

/**
 * data_json dipecah ke beberapa kolom (batas sel spreadsheet 50.000
 * karakter) agar foto unggahan pembuat tetap ikut terbagikan.
 * Total maksimum 6 x 40.000 karakter; foto galeri paling belakang
 * dikurangi dulu bila masih terlalu besar, JSON tidak pernah terpotong.
 */
function invitationDataPatch_(raw) {
  var data = sanitizeInvitationData_(raw);
  var text = JSON.stringify(data);
  while (text.length > 240000 && data.uploadedGallery &&
         data.uploadedGallery.length) {
    data.uploadedGallery.pop();
    text = JSON.stringify(data);
  }
  if (text.length > 240000 && data.uploadedPhoto) {
    delete data.uploadedPhoto;
    text = JSON.stringify(data);
  }
  if (text.length > 240000) {
    delete data.wishes;
    text = JSON.stringify(data).slice(0, 240000);
    try { JSON.parse(text); } catch (e) { text = '{}'; }
  }
  var patch = {};
  var columns = ['data_json', 'data_json_2', 'data_json_3', 'data_json_4',
    'data_json_5', 'data_json_6'];
  columns.forEach(function(column, index) {
    patch[column] = text.slice(index * 40000, (index + 1) * 40000);
  });
  return patch;
}

function readInvitationData_(row) {
  var text = ['data_json', 'data_json_2', 'data_json_3', 'data_json_4',
    'data_json_5', 'data_json_6'].map(function(column) {
    return String(row[column] || '');
  }).join('');
  var data = {};
  try { data = JSON.parse(text || '{}'); } catch (e) { data = {}; }
  return sanitizeInvitationData_(data);
}

function findInvitation_(id) {
  id = String(id || '').trim();
  if (!id) return null;
  var table = readTable_('Undangan');
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].id_undangan || '') === id) {
      return {row: table.rows[i], rowNumber: table.rowNumbers[i]};
    }
  }
  return null;
}

function invitationFields_(inv, existing) {
  existing = existing || {};
  function pick(key, alt, max) {
    var value = inv[key] != null && inv[key] !== '' ? inv[key] : inv[alt];
    if (value == null || value === '') value = existing[key];
    return cleanText_(value, max);
  }
  return {
    jenis_pesta: pick('jenis_pesta', 'type', 80),
    judul: pick('judul', 'title', 200),
    nama_utama: pick('nama_utama', 'mainName', 150),
    nama_kedua: pick('nama_kedua', 'secondName', 150),
    tanggal_acara: pick('tanggal_acara', 'event1Date', 40),
    jam_acara: pick('jam_acara', 'event1Time', 40),
    tempat: pick('tempat', 'event1Place', 200),
    alamat: pick('alamat', 'event1Address', 500),
    tautan_maps: safeHttps_(inv.tautan_maps || inv.event1Maps ||
      existing.tautan_maps),
    tautan_undangan: safeHttps_(inv.tautan_undangan || inv.url ||
      existing.tautan_undangan),
    tema: pick('tema', 'theme', 80)
  };
}

/* ===== Nama tautan cantik (slug) =====
 * Tautan bagikan: https://best-invitation.github.io/Best-Invite/?u=<slug>
 * Query ?u= selalu membuka index.html GitHub Pages (tidak 404 seperti
 * path folder dinamis). Slug unik di tab Undangan.
 */
var SHARE_BASE_URL = 'https://best-invitation.github.io/Best-Invite/';
var RESERVED_SLUGS = ['admin', 'administrator', 'api', 'login', 'daftar',
  'masuk', 'best-invitation', 'undangan', 'index', 'edit', 'rsvp'];

function prettyShareUrl_(slug) {
  return SHARE_BASE_URL + '?u=' + encodeURIComponent(slug);
}

function slugify_(text) {
  var slug = String(text == null ? '' : text)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60).replace(/-+$/g, '');
  return slug;
}

function isValidSlug_(slug) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    slug.length >= 3 && slug.length <= 60;
}

function takenSlugs_(excludeId) {
  var taken = {};
  RESERVED_SLUGS.forEach(function(slug) { taken[slug] = true; });
  readTable_('Undangan').rows.forEach(function(row) {
    var slug = String(row.slug || '').trim().toLowerCase();
    if (slug && String(row.id_undangan || '') !== String(excludeId || '')) {
      taken[slug] = true;
    }
  });
  return taken;
}

function uniqueSlug_(base, excludeId) {
  base = slugify_(base) || 'undangan';
  var taken = takenSlugs_(excludeId);
  if (!taken[base]) return base;
  for (var n = 2; n < 10000; n++) {
    var suffix = '-' + n;
    var candidate = base.slice(0, 60 - suffix.length).replace(/-+$/g, '') +
      suffix;
    if (!taken[candidate]) return candidate;
  }
  return base + '-' + Date.now();
}

/** Slug undangan baru: pilihan pembuat divalidasi, kosong = otomatis. */
function resolveNewSlug_(requested, mainName, secondName) {
  var custom = String(requested == null ? '' : requested).trim().toLowerCase();
  if (custom) {
    if (!isValidSlug_(custom)) {
      throw new Error('Nama tautan hanya boleh huruf kecil, angka, dan ' +
        'strip, 3-60 karakter. Contoh: bang-best-dek-m');
    }
    if (takenSlugs_('')[custom]) {
      throw new Error('Nama tautan "' + custom + '" sudah dipakai. ' +
        'Pilih nama tautan lain ya.');
    }
    return custom;
  }
  return uniqueSlug_([mainName, secondName].filter(Boolean).join(' '), '');
}

function findInvitationBySlug_(slug) {
  slug = String(slug || '').trim().toLowerCase();
  if (!slug) return null;
  var table = readTable_('Undangan');
  for (var i = 0; i < table.rows.length; i++) {
    if (String(table.rows[i].slug || '').trim().toLowerCase() === slug) {
      return {row: table.rows[i], rowNumber: table.rowNumbers[i]};
    }
  }
  return null;
}

/** Cari undangan dari slug (?u=) atau id lama (?inv=). */
function resolveInvitation_(body) {
  var slug = body.slug || body.u;
  if (slug) return findInvitationBySlug_(slug);
  return findInvitation_(body.id_undangan || body.invitationId ||
    body.inv || body.id);
}

/** Undangan lama tanpa slug diberi slug unik saat setup dijalankan. */
function backfillInvitationSlugs_() {
  var table = readTable_('Undangan');
  var filled = 0;
  table.rows.forEach(function(row, index) {
    if (String(row.slug || '').trim()) return;
    var slug = uniqueSlug_(
      [row.nama_utama, row.nama_kedua].filter(Boolean).join(' ') ||
      row.judul || 'undangan', row.id_undangan);
    updateObject_('Undangan', table.rowNumbers[index], {
      slug: slug,
      tautan_undangan: prettyShareUrl_(slug)
    });
    row.slug = slug;
    filled += 1;
  });
  return filled;
}

/** Publik: tamu membuka tautan ?u=<slug> (atau ?inv=<id> lama), tanpa login. */
function getInvitation_(body) {
  ensureWorkbook_();
  var found = resolveInvitation_(body);
  if (!found) {
    return {ok: false, code: 'INVITATION_NOT_FOUND',
      error: 'Undangan tidak ditemukan. Tautan mungkin salah ketik atau undangan sudah dihapus. Periksa lagi nama tautannya ya.'};
  }
  var row = found.row;
  return {
    ok: true,
    invitation: {
      id: String(row.id_undangan || ''),
      slug: String(row.slug || ''),
      jenis_pesta: String(row.jenis_pesta || ''),
      judul: String(row.judul || ''),
      nama_utama: String(row.nama_utama || ''),
      nama_kedua: String(row.nama_kedua || ''),
      tanggal_acara: String(row.tanggal_acara || ''),
      data: readInvitationData_(row)
    }
  };
}

/** Pemilik memperbarui undangan terbagikan tanpa mengurangi kuota lagi. */
function updateInvitation_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAuth_(body.token);
    var found = resolveInvitation_(body);
    if (!found) throw new Error('Undangan tidak ditemukan.');
    var isOwner = String(found.row.id_pengguna || '') ===
      String(auth.row.id_pengguna || '');
    if (!isOwner && !isAdmin_(auth.row)) {
      throw new Error('Hanya pemilik undangan yang bisa memperbaruinya.');
    }
    var inv = body.invitation || {};
    var patch = invitationFields_(inv, found.row);
    var dataPatch = invitationDataPatch_(inv.data || inv.state || inv);
    Object.keys(dataPatch).forEach(function(key) {
      patch[key] = dataPatch[key];
    });
    // Nama tautan: diubah bila pembuat mengisi nama baru (harus valid &
    // belum dipakai undangan lain); undangan lama tanpa slug otomatis
    // diberi slug cantik dari nama.
    var requestedSlug = String(inv.slug == null ? '' : inv.slug)
      .trim().toLowerCase();
    var currentSlug = String(found.row.slug || '').trim().toLowerCase();
    var finalSlug = currentSlug;
    if (requestedSlug && requestedSlug !== currentSlug) {
      if (!isValidSlug_(requestedSlug)) {
        throw new Error('Nama tautan hanya boleh huruf kecil, angka, dan ' +
          'strip, 3-60 karakter. Contoh: bang-best-dek-m');
      }
      if (takenSlugs_(found.row.id_undangan)[requestedSlug]) {
        throw new Error('Nama tautan "' + requestedSlug + '" sudah dipakai. ' +
          'Pilih nama tautan lain ya.');
      }
      finalSlug = requestedSlug;
    } else if (!currentSlug) {
      finalSlug = uniqueSlug_(
        [patch.nama_utama, patch.nama_kedua].filter(Boolean).join(' ') ||
        'undangan', found.row.id_undangan);
    }
    patch.slug = finalSlug;
    patch.tautan_undangan = prettyShareUrl_(finalSlug);
    patch.tanggal_diubah = new Date();
    updateObject_('Undangan', found.rowNumber, patch);
    return {
      ok: true,
      invitationId: String(found.row.id_undangan || ''),
      slug: finalSlug,
      shareUrl: prettyShareUrl_(finalSlug),
      quota: quotaForUser_(auth.row),
      message: 'Undangan terbagikan diperbarui. Tautan tamu yang sudah terkirim langsung menampilkan isi terbaru, kuota tidak berkurang.'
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

/* ================= Administrator ================= */

function donationStatus_(row) {
  return String(row.status_persetujuan || row.status_verifikasi || '')
    .trim().toLowerCase();
}

function publicDonation_(row) {
  var when = parseDate_(row.waktu_donasi);
  return {
    id: String(row.id_donasi || ''),
    id_pengguna: String(row.id_pengguna || ''),
    nama: String(row.nama || ''),
    whatsapp: String(row.whatsapp_pembuat || ''),
    nominal: Math.floor(Number(row.nominal) || 0),
    kanal: String(row.kanal || ''),
    status: String(row.status_persetujuan || row.status_verifikasi || ''),
    kuota_tambahan: Math.floor(Number(row.kuota_tambahan) || 0),
    catatan: String(row.catatan || ''),
    waktu_donasi: when ? when.toISOString() : String(row.waktu_donasi || '')
  };
}

function adminDashboard_(body) {
  ensureWorkbook_();
  requireAdmin_(body.token);
  var users = readTable_('Pengguna').rows;
  var invitations = readTable_('Undangan').rows;
  var rsvps = readTable_('Tamu_RSVP').rows;
  var donations = readTable_('Donasi').rows;
  var pending = donations.filter(function(row) {
    return donationStatus_(row) === 'menunggu persetujuan';
  });
  var approved = donations.filter(function(row) {
    return donationStatus_(row) === 'disetujui';
  });
  function byNewest(key) {
    return function(a, b) {
      var da = parseDate_(a[key]); var db = parseDate_(b[key]);
      return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
    };
  }
  return {
    ok: true,
    summary: {
      totalUsers: users.length,
      totalInvitations: invitations.length,
      totalRsvps: rsvps.length,
      pendingDonations: pending.length,
      approvedDonations: approved.length,
      totalDonations: donations.length
    },
    donations: donations.slice().sort(byNewest('waktu_donasi'))
      .slice(0, 100).map(publicDonation_),
    pendingDonations: pending.slice().sort(byNewest('waktu_donasi'))
      .slice(0, 100).map(publicDonation_),
    users: users.slice().sort(byNewest('tanggal_daftar')).slice(0, 200)
      .map(function(row) {
        var pub = publicUser_(row);
        pub.undangan_terpakai =
          Math.max(0, Math.floor(Number(row.undangan_terpakai) || 0));
        var registered = parseDate_(row.tanggal_daftar);
        pub.tanggal_daftar = registered ? registered.toISOString() : '';
        return pub;
      }),
    invitations: invitations.slice().sort(byNewest('tanggal_dibuat'))
      .slice(0, 100).map(function(row) {
        var created = parseDate_(row.tanggal_dibuat);
        return {
          id: String(row.id_undangan || ''),
          id_pengguna: String(row.id_pengguna || ''),
          jenis_pesta: String(row.jenis_pesta || ''),
          judul: String(row.judul || ''),
          nama_utama: String(row.nama_utama || ''),
          nama_kedua: String(row.nama_kedua || ''),
          slug: String(row.slug || ''),
          tanggal_acara: String(row.tanggal_acara || ''),
          status: String(row.status || ''),
          tanggal_dibuat: created ? created.toISOString() : ''
        };
      })
  };
}

function adminApproveDonation_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    requireAdmin_(body.token);
    var id = String(body.id_donasi || body.id || '').trim();
    var decision = String(body.keputusan || body.decision || body.status || '')
      .trim().toLowerCase();
    if (!id) throw new Error('ID donasi wajib diisi.');
    if (decision !== 'disetujui' && decision !== 'ditolak') {
      throw new Error('Keputusan harus Disetujui atau Ditolak.');
    }
    var table = readTable_('Donasi');
    var found = null;
    for (var i = 0; i < table.rows.length; i++) {
      if (String(table.rows[i].id_donasi || '') === id) {
        found = {row: table.rows[i], rowNumber: table.rowNumbers[i]};
        break;
      }
    }
    if (!found) throw new Error('Donasi tidak ditemukan.');
    var nominal = Math.floor(Number(found.row.nominal) || 0);
    var packages = Math.max(1, Math.floor(nominal / DONATION_AMOUNT));
    var approvedNow = decision === 'disetujui';
    updateObject_('Donasi', found.rowNumber, {
      status_verifikasi: approvedNow ? 'Disetujui' : 'Ditolak',
      status_persetujuan: approvedNow ? 'Disetujui' : 'Ditolak',
      kuota_tambahan: approvedNow ? packages * DONATION_QUOTA : 0,
      disetujui_oleh: 'Administrator',
      tanggal_persetujuan: new Date()
    });
    found.row.status_persetujuan = approvedNow ? 'Disetujui' : 'Ditolak';
    found.row.kuota_tambahan = approvedNow ? packages * DONATION_QUOTA : 0;
    return {
      ok: true,
      donation: publicDonation_(found.row),
      message: approvedNow
        ? 'Donasi disetujui. Kuota pembuat bertambah ' +
          (packages * DONATION_QUOTA) + ' undangan.'
        : 'Donasi ditolak.'
    };
  });
}

function adminSetUserStatus_(body) {
  return withLock_(function() {
    ensureWorkbook_();
    var auth = requireAdmin_(body.token);
    var targetId = String(body.id_pengguna || body.userId || '').trim();
    var targetWhatsapp = normalizeWhatsapp_(body.whatsapp);
    var status = String(body.status || '').trim().toLowerCase();
    if (status !== 'aktif' && status !== 'nonaktif') {
      throw new Error('Status harus Aktif atau Nonaktif.');
    }
    if (!targetId && !targetWhatsapp) {
      throw new Error('ID pengguna atau nomor WhatsApp wajib diisi.');
    }
    var table = readTable_('Pengguna');
    var found = null;
    for (var i = 0; i < table.rows.length; i++) {
      var row = table.rows[i];
      if ((targetId && String(row.id_pengguna || '') === targetId) ||
          (targetWhatsapp &&
            normalizeWhatsapp_(row.whatsapp) === targetWhatsapp)) {
        found = {row: row, rowNumber: table.rowNumbers[i]};
        break;
      }
    }
    if (!found) throw new Error('Pengguna tidak ditemukan.');
    if (String(found.row.id_pengguna || '') ===
        String(auth.row.id_pengguna || '')) {
      throw new Error('Administrator tidak bisa mengubah status akunnya sendiri.');
    }
    if (isAdmin_(found.row)) {
      throw new Error('Akun Administrator lain tidak bisa diubah dari panel ini.');
    }
    updateObject_('Pengguna', found.rowNumber, {
      status: status === 'aktif' ? 'Aktif' : 'Nonaktif'
    });
    found.row.status = status === 'aktif' ? 'Aktif' : 'Nonaktif';
    return {
      ok: true,
      user: publicUser_(found.row),
      message: 'Status pengguna menjadi ' + found.row.status + '.'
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
