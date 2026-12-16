/**
 * app.js — YOBÜ M.M.F. Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi
 *
 * Çekirdek Mühendislik İlkeleri:
 * 1) Tek Doğru Kaynak (Single Source of Truth): Tüm metrikler doğrudan 32 park
 *    cebinin güncel dizisinden dinamik hesaplanır (dolu + bos + rezerve === 32).
 * 2) HC-SR04 Sensör Eşik & Filtre Motoru:
 *    - distance <= 0 -> Gürültü/Hatalı Ölçüm Filtrelendi (paket gönderilmez).
 *    - 0 < distance < 10.0 -> DOLU (Kırmızı LED aktif).
 *    - 10.0 <= distance <= 15.0 -> Histerezis (önceki durum korunur).
 *    - distance > 15.0 -> BOS (Yeşil LED aktif).
 * 3) Şeffaf Algoritma Puanlama: Maliyet = Sürüş_m × 0.4 + Yürüme_m × 0.6
 * 4) Canlı SQL Veri Tabanı, Sürdürülebilirlik Kazanımları, 6 Vektörel Pafta +
 *    Lightbox/PDF Yazdırma ve Saf JavaScript ISO-18004 QR Kod Modalı.
 */

(function (globalScope) {
  'use strict';

  const Data =
    typeof module !== 'undefined' && module.exports
      ? require('./data.js')
      : globalScope.ParkingData;

  const OCCUPIED_MAX = Data.PROJECT_META.occupiedThresholdCm; // 10.0
  const FREE_MIN = Data.PROJECT_META.freeThresholdCm;         // 15.0
  const RESERVATION_SECONDS = Data.PROJECT_META.reservationDurationSec; // 900
  const DRIVE_W = Data.PROJECT_META.driveWeight;              // 0.4
  const WALK_W = Data.PROJECT_META.walkWeight;                // 0.6

  /* ========================================================================
     1. SAF ÇEKİRDEK İŞ MANTIĞI (TEST EDİLEBİLİR & TEK DOĞRU KAYNAK)
     ======================================================================== */

  function formatTimeStamp(dateObj) {
    const d = dateObj || new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  }

  function formatCountdown(totalSeconds) {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function computeSpotCost(spot) {
    return Number((spot.driveDistanceM * DRIVE_W + spot.distanceToEntranceM * WALK_W).toFixed(2));
  }

  /**
   * Tek Doğru Kaynak (Single Source of Truth) Metrik Motoru
   */
  function computeMetrics(spots) {
    const total = spots.length;
    let occupied = 0;
    let free = 0;
    let reserved = 0;
    let disabledTotal = 0;
    let disabledFree = 0;
    let disabledOccupied = 0;
    let disabledReserved = 0;
    let topRowFree = 0;
    let topRowOccupied = 0;
    let topRowReserved = 0;
    let bottomRowFree = 0;
    let bottomRowOccupied = 0;
    let bottomRowReserved = 0;

    const byNode = {
      'NODE-1': { total: 0, occupied: 0, free: 0, reserved: 0 },
      'NODE-2': { total: 0, occupied: 0, free: 0, reserved: 0 },
      'NODE-3': { total: 0, occupied: 0, free: 0, reserved: 0 },
      'NODE-4': { total: 0, occupied: 0, free: 0, reserved: 0 }
    };

    for (const spot of spots) {
      const nodeBucket = byNode[spot.nodeId];
      if (nodeBucket) nodeBucket.total += 1;
      if (spot.type === 'ENGELLI') disabledTotal += 1;

      if (spot.status === 'DOLU') {
        occupied += 1;
        if (nodeBucket) nodeBucket.occupied += 1;
        if (spot.type === 'ENGELLI') disabledOccupied += 1;
        if (spot.row === 'UST') topRowOccupied += 1;
        else bottomRowOccupied += 1;
      } else if (spot.status === 'BOS') {
        free += 1;
        if (nodeBucket) nodeBucket.free += 1;
        if (spot.type === 'ENGELLI') disabledFree += 1;
        if (spot.row === 'UST') topRowFree += 1;
        else bottomRowFree += 1;
      } else if (spot.status === 'REZERVE') {
        reserved += 1;
        if (nodeBucket) nodeBucket.reserved += 1;
        if (spot.type === 'ENGELLI') disabledReserved += 1;
        if (spot.row === 'UST') topRowReserved += 1;
        else bottomRowReserved += 1;
      }
    }

    const occupancyPercent = total > 0 ? (occupied / total) * 100 : 0;
    const reservedPercent = total > 0 ? (reserved / total) * 100 : 0;

    return {
      total,
      occupied,
      free,
      reserved,
      disabledTotal,
      disabledFree,
      disabledOccupied,
      disabledReserved,
      topRowFree,
      topRowOccupied,
      topRowReserved,
      bottomRowFree,
      bottomRowOccupied,
      bottomRowReserved,
      occupancyPercent,
      occupancyFormatted: occupancyPercent.toFixed(1),
      reservedPercent,
      byNode
    };
  }

  /**
   * HC-SR04 Mesafe Değerlendirme, Gürültü Filtresi ve Histerezis Motoru
   */
  function evaluateSensorReading(spot, rawDistanceCm) {
    const distanceCm = Number(Number(rawDistanceCm).toFixed(1));
    const currentLedRed = spot.status === 'DOLU';
    const currentLedGreen = spot.status === 'BOS';

    if (Number.isNaN(distanceCm) || distanceCm <= 0) {
      return {
        action: 'FILTERED',
        distanceCm: Number.isNaN(distanceCm) ? -1.0 : distanceCm,
        packetSent: false,
        payload: null,
        sensorStatus: spot.status,
        ledRed: currentLedRed,
        ledGreen: currentLedGreen,
        message: 'Gürültü/Hatalı Ölçüm Filtrelendi'
      };
    }

    if (distanceCm >= OCCUPIED_MAX && distanceCm <= FREE_MIN) {
      return {
        action: 'HYSTERESIS',
        distanceCm,
        packetSent: false,
        payload: null,
        sensorStatus: spot.status,
        ledRed: currentLedRed,
        ledGreen: currentLedGreen,
        message: 'Histerezis (Ölü Bant 10.0–15.0 cm) — Önceki durum korundu'
      };
    }

    if (distanceCm < OCCUPIED_MAX) {
      return {
        action: 'UPDATE',
        distanceCm,
        packetSent: true,
        payload: {
          node_id: spot.nodeId,
          spot_id: spot.id,
          distance_cm: distanceCm,
          status: 'DOLU'
        },
        sensorStatus: 'DOLU',
        ledRed: true,
        ledGreen: false,
        message: 'Araç algılandı — Kırmızı LED aktif'
      };
    }

    return {
      action: 'UPDATE',
      distanceCm,
      packetSent: true,
      payload: {
        node_id: spot.nodeId,
        spot_id: spot.id,
        distance_cm: distanceCm,
        status: 'BOS'
      },
      sensorStatus: 'BOS',
      ledRed: false,
      ledGreen: true,
      message: 'Park cebi boş — Yeşil LED aktif'
    };
  }

  /**
   * Ağırlıklı Maliyet Puanlaması: Maliyet = Sürüş_m × 0.4 + Yürüme_m × 0.6
   */
  function rankCandidateSpots(spots, requestedType, excludeSpotId) {
    const type = requestedType === 'ENGELLI' ? 'ENGELLI' : 'STANDART';
    const candidates = spots
      .filter((spot) => spot.status === 'BOS' && spot.type === type && spot.id !== excludeSpotId)
      .map((spot) => ({
        spot,
        costScore: computeSpotCost(spot)
      }));

    candidates.sort((a, b) => {
      if (a.costScore !== b.costScore) return a.costScore - b.costScore;
      if (a.spot.distanceToEntranceM !== b.spot.distanceToEntranceM) {
        return a.spot.distanceToEntranceM - b.spot.distanceToEntranceM;
      }
      return a.spot.number - b.spot.number;
    });

    return candidates;
  }

  function findNearestFreeSpot(spots, requestedType, excludeSpotId) {
    const ranked = rankCandidateSpots(spots, requestedType, excludeSpotId);
    return ranked.length > 0 ? ranked[0].spot : null;
  }

  /**
   * Çekirdek Durum Motoru
   */
  function createParkingEngine(callbacks) {
    const hooks = callbacks || {};
    let reservationSeq = 100;

    const state = {
      spots: Data.createInitialSpots('Başlangıç'),
      reservations: [],
      reservationHistory: [],
      logs: [],
      activeTab: 'map',
      adminSubTab: 'overview',
      sqlActiveTable: 'park_cepleri',
      sqlSearch: '',
      sqlStatusFilter: 'ALL',
      lastChangedSpotId: null,
      selectedSpotId: 'P-08',
      recommendedSpotId: null,
      activeRouteSpotId: null,
      noiseFlashSpotId: null,
      recommendType: 'STANDART',
      decisionCard: null, // { chosenSpotId, requestedType, rows: [...], open: true }
      logFilter: 'ALL',
      testResults: {},
      layers: {
        hardware: false,
        accessibility: false,
        distance: false
      },
      traffic: {
        running: false,
        speed: 1
      },
      userCar: {
        mode: 'AT_ENTRY', // 'AT_ENTRY' | 'DRIVING_TO_SPOT' | 'PARKED' | 'DRIVING_EXIT'
        parkedSpotId: null,
        targetSpotId: null
      },
      scaleMode: 'both',
      stats: {
        packetsProcessed: 1,
        filteredNoiseCount: 0,
        hysteresisCount: 0,
        violationCount: 0,
        guidedVehicles: 21, // Başlangıçtaki 21 dolu araç + canlı oturum yönlendirmeleri
        wifiLatencyMs: Data.HARDWARE_POWER_SPECS.baseWifiLatencyMs
      }
    };

    function getSpot(spotId) {
      return state.spots.find((s) => s.id === spotId) || null;
    }

    function getReservationBySpot(spotId) {
      return state.reservations.find((r) => r.spotId === spotId) || null;
    }

    function markSpotChanged(spotId) {
      state.lastChangedSpotId = spotId;
    }

    function upsertReservationHistory(rzv, dbStatus) {
      const existing = state.reservationHistory.find((h) => h.id === rzv.id);
      const record = {
        id: rzv.id,
        spotId: rzv.spotId,
        nodeId: rzv.nodeId,
        spotType: rzv.spotType,
        remainingSeconds: rzv.remainingSeconds,
        dbStatus,
        transferredFrom: rzv.transferredFrom || null,
        createdAt: rzv.createdAt
      };
      if (existing) {
        Object.assign(existing, record);
      } else {
        state.reservationHistory.unshift(record);
      }
    }

    function buildDecisionSnapshot(requestedType, chosenSpot, excludeId) {
      const ranked = rankCandidateSpots(state.spots, requestedType, excludeId);
      const rows = ranked.slice(0, 3).map((item) => ({
        spotId: item.spot.id,
        nodeId: item.spot.nodeId,
        driveDistanceM: item.spot.driveDistanceM,
        driveTimeSec: item.spot.driveTimeSec,
        walkDistanceM: item.spot.distanceToEntranceM,
        walkTimeSec: item.spot.walkTimeSec,
        spotType: item.spot.type,
        costScore: item.costScore,
        selected: chosenSpot ? item.spot.id === chosenSpot.id : false
      }));

      // Eğer kullanıcı manuel bir cebi rezerve ettiyse ve o cep zaten top 3'te değilse ekle
      if (chosenSpot && !rows.some((r) => r.spotId === chosenSpot.id)) {
        rows.unshift({
          spotId: chosenSpot.id,
          nodeId: chosenSpot.nodeId,
          driveDistanceM: chosenSpot.driveDistanceM,
          driveTimeSec: chosenSpot.driveTimeSec,
          walkDistanceM: chosenSpot.distanceToEntranceM,
          walkTimeSec: chosenSpot.walkTimeSec,
          spotType: chosenSpot.type,
          costScore: computeSpotCost(chosenSpot),
          selected: true
        });
        if (rows.length > 3) rows.length = 3;
      }

      return {
        chosenSpotId: chosenSpot ? chosenSpot.id : null,
        requestedType,
        rows,
        open: rows.length > 0
      };
    }

    function addLog(category, message, jsonPayload) {
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time: formatTimeStamp(),
        category,
        message,
        json: jsonPayload ? JSON.stringify(jsonPayload) : null
      };
      state.logs.unshift(entry);
      if (state.logs.length > 250) state.logs.length = 250;
      return entry;
    }

    function seedInitialLogs() {
      state.logs = [];
      addLog(
        'WS',
        'Sistem başlatıldı — 32 park cebi tek doğru kaynak üzerinden senkronize edildi (Dolu: 21, Boş: 11, Engelli Boş: 1, Doluluk: %65.6).'
      );
      addLog(
        'WS',
        'NODE-1 (P-01–P-08), NODE-2 (P-09–P-16), NODE-3 (P-17–P-24), NODE-4 (P-25–P-32) Kampüs Wi-Fi bağlantısı aktif.'
      );
      addLog('POST', 'Örnek senkron paketi alındı [NODE-1 | P-04]', {
        node_id: 'NODE-1',
        spot_id: 'P-04',
        distance_cm: 28.5,
        status: 'BOS'
      });
    }

    function notify(type, title, body) {
      if (typeof hooks.onNotify === 'function') hooks.onNotify(type, title, body);
    }

    function pulseBarrier(durationMs) {
      if (typeof hooks.onBarrierOpen === 'function') hooks.onBarrierOpen(durationMs || 4200);
    }

    function pulseNoiseFlash(spotId) {
      state.noiseFlashSpotId = spotId;
      if (typeof hooks.onNoiseFlash === 'function') hooks.onNoiseFlash(spotId);
    }

    function emitChange() {
      if (typeof hooks.onChange === 'function') hooks.onChange(state);
    }

    function reserveSpot(spotId, options) {
      const opts = options || {};
      const spot = getSpot(spotId);
      if (!spot) return { ok: false, reason: 'Park cebi bulunamadı.' };
      if (spot.status !== 'BOS') return { ok: false, reason: `${spot.id} şu anda boş değil (${spot.status}).` };

      // Rezerve etmeden önce aday puanlama tablosunu oluştur (cebin kendisi BOS iken)
      state.decisionCard = buildDecisionSnapshot(spot.type, spot, null);

      reservationSeq += 1;
      const reservation = {
        id: `RZV-${reservationSeq}`,
        spotId: spot.id,
        nodeId: spot.nodeId,
        spotType: spot.type,
        createdAt: formatTimeStamp().slice(0, 8),
        remainingSeconds: RESERVATION_SECONDS,
        transferredFrom: opts.transferredFrom || null,
        transferNote: opts.transferNote || null
      };

      spot.status = 'REZERVE';
      spot.ledRed = false;
      spot.ledGreen = false;
      spot.lastUpdated = formatTimeStamp().slice(0, 8);
      markSpotChanged(spot.id);

      state.reservations.unshift(reservation);
      upsertReservationHistory(reservation, 'AKTIF');
      state.stats.guidedVehicles += 1;
      state.selectedSpotId = spot.id;
      state.activeRouteSpotId = spot.id;
      state.recommendedSpotId = null;

      pulseBarrier(5000);

      addLog(
        'REZERVASYON',
        `${reservation.id} başlatıldı: ${spot.id} (${spot.type === 'ENGELLI' ? 'Engelli' : 'Standart'}, ${spot.nodeId}) 15:00 dk rezerve edildi. Maliyet: ${computeSpotCost(spot)}.`
      );
      if (!opts.silentToast) {
        notify(
          'info',
          `Rezervasyon Başlatıldı (${spot.id})`,
          `${spot.id} park cebi 15:00 dk ayrıldı. Bariyer açıldı, sürüş ve yaya rotası çizildi.`
        );
      }
      emitChange();
      return { ok: true, reservation };
    }

    function confirmReservationArrival(reservationId) {
      const idx = state.reservations.findIndex((r) => r.id === reservationId);
      if (idx === -1) return { ok: false };

      const rzv = state.reservations[idx];
      const spot = getSpot(rzv.spotId);
      state.reservations.splice(idx, 1);
      upsertReservationHistory(rzv, 'ONAYLANDI');

      if (spot) {
        const confirmedDistance = 6.2;
        spot.status = 'DOLU';
        spot.lastDistanceCm = confirmedDistance;
        spot.ledRed = true;
        spot.ledGreen = false;
        spot.lastUpdated = formatTimeStamp().slice(0, 8);
        markSpotChanged(spot.id);
        state.stats.packetsProcessed += 1;

        if (state.activeRouteSpotId === spot.id) {
          state.activeRouteSpotId = state.reservations.length > 0 ? state.reservations[0].spotId : null;
        }

        const payload = {
          node_id: spot.nodeId,
          spot_id: spot.id,
          distance_cm: confirmedDistance,
          status: 'DOLU'
        };
        addLog('REZERVASYON', `${rzv.id} onaylandı: ${spot.id} cebi DOLU durumuna geçirildi.`, payload);
        notify('success', `Park Onaylandı (${spot.id})`, `${rzv.id} tamamlandı. ${spot.id} DOLU (Kırmızı LED) olarak güncellendi.`);
      }

      emitChange();
      return { ok: true };
    }

    function cancelReservation(reservationId, isTimeout) {
      const idx = state.reservations.findIndex((r) => r.id === reservationId);
      if (idx === -1) return { ok: false };

      const rzv = state.reservations[idx];
      const spot = getSpot(rzv.spotId);
      state.reservations.splice(idx, 1);
      upsertReservationHistory(rzv, isTimeout ? 'SURESI_DOLDU' : 'IPTAL');

      if (spot && spot.status === 'REZERVE') {
        spot.status = 'BOS';
        spot.ledRed = false;
        spot.ledGreen = true;
        spot.lastUpdated = formatTimeStamp().slice(0, 8);
        markSpotChanged(spot.id);
      }

      if (state.activeRouteSpotId === rzv.spotId) {
        state.activeRouteSpotId = state.reservations.length > 0 ? state.reservations[0].spotId : null;
      }

      if (isTimeout) {
        addLog('REZERVASYON', `${rzv.id} süresi doldu (00:00): ${rzv.spotId} otomatik olarak BOŞ durumuna döndürüldü.`);
        notify('warning', `Rezervasyon Süresi Doldu (${rzv.spotId})`, `${rzv.spotId} cebi otomatik olarak BOŞ durumuna alındı.`);
      } else {
        addLog('REZERVASYON', `${rzv.id} iptal edildi; ${rzv.spotId} tekrar BOŞ.`);
        notify('info', `Rezervasyon İptal Edildi (${rzv.spotId})`, `${rzv.spotId} cebi tekrar BOŞ durumuna döndürüldü.`);
      }

      emitChange();
      return { ok: true };
    }

    function speedUpReservation(reservationId, secondsLeft) {
      const rzv = state.reservations.find((r) => r.id === reservationId);
      if (!rzv) return { ok: false };
      rzv.remainingSeconds = Math.max(1, secondsLeft || 5);
      upsertReservationHistory(rzv, 'AKTIF');
      addLog('REZERVASYON', `${rzv.id} (${rzv.spotId}) hızlı test: kalan süre ${rzv.remainingSeconds} sn.`);
      emitChange();
      return { ok: true };
    }

    function tickReservations() {
      if (state.reservations.length === 0) return;
      const expiredIds = [];

      for (const rzv of state.reservations) {
        rzv.remainingSeconds -= 1;
        if (rzv.remainingSeconds <= 0) {
          rzv.remainingSeconds = 0;
          expiredIds.push(rzv.id);
        }
        upsertReservationHistory(rzv, 'AKTIF');
      }

      if (expiredIds.length > 0) {
        for (const id of expiredIds) cancelReservation(id, true);
      } else if (typeof hooks.onTick === 'function') {
        hooks.onTick(state);
      } else {
        emitChange();
      }
    }

    /**
     * Sensör Paketi İşleme (Gürültü Filtresi + Histerezis + Yetkisiz Park İhlali)
     */
    function processSensorInput(spotId, rawDistanceCm, options) {
      const opts = options || {};
      const spot = getSpot(spotId);
      if (!spot) return { ok: false, reason: 'Park cebi bulunamadı.' };

      const previousStatus = spot.status;
      const evaluation = evaluateSensorReading(spot, rawDistanceCm);
      const sourcePrefix = opts.source ? `[${opts.source}] ` : '';

      // 1) Gürültü / Yankı Hatası (<= 0 cm)
      if (evaluation.action === 'FILTERED') {
        state.stats.filteredNoiseCount += 1;
        pulseNoiseFlash(spot.id);
        addLog(
          'FILTER',
          `${sourcePrefix}[${spot.nodeId} | ${spot.id}] Mesafe: ${evaluation.distanceCm.toFixed(1)} cm — Gürültü/Hatalı Ölçüm Filtrelendi (paket gönderilmedi, "${previousStatus}" korundu).`
        );
        if (!opts.silentToast) {
          notify(
            'purple',
            `Yankı Hatası Filtrelendi (${spot.id})`,
            `${evaluation.distanceCm.toFixed(1)} cm ≤ 0 ölçümü reddedildi. Paket gönderilmedi ve "${previousStatus}" korundu.`
          );
        }
        emitChange();
        return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: false, transferredTo: null };
      }

      // 2) Histerezis (10.0 .. 15.0 cm)
      if (evaluation.action === 'HYSTERESIS') {
        state.stats.hysteresisCount += 1;
        spot.lastDistanceCm = evaluation.distanceCm;
        spot.lastUpdated = formatTimeStamp().slice(0, 8);
        addLog(
          'HYSTERESIS',
          `${sourcePrefix}[${spot.nodeId} | ${spot.id}] Mesafe: ${evaluation.distanceCm.toFixed(1)} cm — Histerezis (10.0–15.0 cm), "${previousStatus}" korundu.`
        );
        if (!opts.silentToast) {
          notify('info', `Histerezis Ölü Bandı (${spot.id})`, `${evaluation.distanceCm.toFixed(1)} cm bandında önceki durum ("${previousStatus}") korundu.`);
        }
        emitChange();
        return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: false, transferredTo: null };
      }

      // 3) Geçerli HTTP POST Paketi
      state.stats.packetsProcessed += 1;
      state.stats.wifiLatencyMs = 12 + (state.stats.packetsProcessed % 7);
      spot.lastDistanceCm = evaluation.distanceCm;
      spot.lastUpdated = formatTimeStamp().slice(0, 8);

      addLog('POST', `${sourcePrefix}HTTP POST /api/v1/telemetry [${spot.nodeId} | ${spot.id}]`, evaluation.payload);

      // YETKİSİZ PARK İHLALİ
      const activeRzv = getReservationBySpot(spot.id);
      if (activeRzv && evaluation.sensorStatus === 'DOLU') {
        state.stats.violationCount += 1;
        spot.status = 'DOLU';
        spot.ledRed = true;
        spot.ledGreen = false;
        markSpotChanged(spot.id);

        let alternative = findNearestFreeSpot(state.spots, activeRzv.spotType, spot.id);
        let fallbackToStandard = false;
        if (!alternative && activeRzv.spotType === 'ENGELLI') {
          alternative = findNearestFreeSpot(state.spots, 'STANDART', spot.id);
          fallbackToStandard = Boolean(alternative);
        }

        if (alternative) {
          // Karar puanlama tablosunu yeni aktarım anında güncelle
          state.decisionCard = buildDecisionSnapshot(alternative.type, alternative, spot.id);

          const oldSpotId = spot.id;
          activeRzv.transferredFrom = oldSpotId;
          activeRzv.spotId = alternative.id;
          activeRzv.nodeId = alternative.nodeId;
          activeRzv.spotType = alternative.type;
          activeRzv.transferNote = fallbackToStandard
            ? `${oldSpotId} ihlali sonrası boş engelli cebi kalmadığı için en yakın standart cebe aktarıldı`
            : `${oldSpotId} yetkisiz park ihlali nedeniyle otomatik aktarıldı`;

          alternative.status = 'REZERVE';
          alternative.ledRed = false;
          alternative.ledGreen = false;
          alternative.lastUpdated = formatTimeStamp().slice(0, 8);
          markSpotChanged(alternative.id);
          upsertReservationHistory(activeRzv, 'AKTIF');

          state.selectedSpotId = alternative.id;
          state.activeRouteSpotId = alternative.id;
          state.recommendedSpotId = alternative.id;
          pulseBarrier(5000);

          addLog(
            'IHLAL',
            `YETKİSİZ PARK İHLALİ! Rezerve ${oldSpotId} cebine onaysız araç girişi (${evaluation.distanceCm.toFixed(1)} cm). ${activeRzv.id} rezervasyonu otomatik olarak ${alternative.id} (Maliyet: ${computeSpotCost(alternative)}) cebine aktarıldı.`,
            evaluation.payload
          );
          notify(
            'danger',
            `Yetkisiz Park İhlali (${oldSpotId} → ${alternative.id})`,
            `Onaysız araç girişi algılandı! Rezervasyonunuz ve rotanız en düşük maliyetli yeni boş cep ${alternative.id} cebine otomatik aktarıldı.`
          );

          emitChange();
          return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: true, transferredTo: alternative.id };
        }

        const idx = state.reservations.findIndex((r) => r.id === activeRzv.id);
        if (idx !== -1) state.reservations.splice(idx, 1);
        upsertReservationHistory(activeRzv, 'IHLAL_IPTAL');
        if (state.activeRouteSpotId === spot.id) state.activeRouteSpotId = null;

        addLog('IHLAL', `YETKİSİZ PARK İHLALİ! ${spot.id} doldu; alternatif boş cep kalmadığından ${activeRzv.id} sonlandırıldı.`, evaluation.payload);
        notify('danger', `Yetkisiz Park İhlali (${spot.id})`, `Aktarılacak başka boş cep kalmadığından rezervasyon sonlandırıldı.`);
        emitChange();
        return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: true, transferredTo: null };
      }

      if (activeRzv && evaluation.sensorStatus === 'BOS' && !opts.forceReleaseReservation) {
        addLog('WS', `${sourcePrefix}[${spot.nodeId} | ${spot.id}] Rezerve cep fiziksel olarak boş doğrulandı; ${activeRzv.id} aktif.`);
        emitChange();
        return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: false, transferredTo: null };
      }

      spot.status = evaluation.sensorStatus;
      spot.ledRed = evaluation.ledRed;
      spot.ledGreen = evaluation.ledGreen;
      markSpotChanged(spot.id);

      if (previousStatus === 'BOS' && spot.status === 'DOLU') {
        state.stats.guidedVehicles += 1;
        pulseBarrier(2600);
      }
      if (spot.status !== 'BOS' && state.recommendedSpotId === spot.id) state.recommendedSpotId = null;
      if (spot.status !== 'BOS' && spot.status !== 'REZERVE' && state.activeRouteSpotId === spot.id) {
        state.activeRouteSpotId = null;
      }
      if (spot.id === state.userCar.parkedSpotId && spot.status === 'BOS') {
        state.userCar.mode = 'AT_ENTRY';
        state.userCar.parkedSpotId = null;
      }

      emitChange();
      return { ok: true, ...evaluation, previousStatus, finalStatus: spot.status, violation: false, transferredTo: null };
    }

    function recommendNearestSpot(requestedType) {
      const type = requestedType || state.recommendType;
      state.recommendType = type;
      const ranked = rankCandidateSpots(state.spots, type, null);
      const best = ranked.length > 0 ? ranked[0].spot : null;

      state.recommendedSpotId = best ? best.id : null;
      state.activeRouteSpotId = best ? best.id : null;

      if (best) {
        state.selectedSpotId = best.id;
        state.decisionCard = buildDecisionSnapshot(type, best, null);
        state.stats.guidedVehicles += 1;
        pulseBarrier(4600);
        addLog(
          'WS',
          `Algoritma Önerisi (${type === 'ENGELLI' ? 'Engelli' : 'Standart'}): ${best.id} seçildi (Maliyet: ${computeSpotCost(best)}, Sürüş: ${best.driveDistanceM} m, Yürüme: ${best.distanceToEntranceM} m).`
        );
        notify(
          'success',
          `En Yakın Boş Cep: ${best.id} (Maliyet: ${computeSpotCost(best)})`,
          `Sürüş: ${best.driveDistanceM} m (~${best.driveTimeSec} sn) • Ana Girişe yürüme: ${best.distanceToEntranceM} m (~${best.walkTimeSec} sn).`
        );
      } else {
        state.decisionCard = null;
        addLog('WS', `Algoritma Önerisi (${type}): Uygun boş park cebi bulunamadı.`);
        notify('warning', 'Uygun Boş Cep Bulunamadı', `${type === 'ENGELLI' ? 'Engelli' : 'Standart'} tipinde boş cep kalmadı.`);
      }
      emitChange();
      return best;
    }

    function parkUserCarAt(spotId, reservationId) {
      const spot = getSpot(spotId);
      if (!spot) return { ok: false, reason: 'Park cebi bulunamadı.' };

      const activeRzv =
        (reservationId && state.reservations.find((r) => r.id === reservationId)) ||
        getReservationBySpot(spotId);

      if (activeRzv) {
        const idx = state.reservations.findIndex((r) => r.id === activeRzv.id);
        if (idx !== -1) state.reservations.splice(idx, 1);
        upsertReservationHistory(activeRzv, 'ONAYLANDI');
      } else {
        state.stats.guidedVehicles += 1;
      }

      const confirmedDistance = 6.2;
      spot.status = 'DOLU';
      spot.lastDistanceCm = confirmedDistance;
      spot.ledRed = true;
      spot.ledGreen = false;
      spot.lastUpdated = formatTimeStamp().slice(0, 8);
      markSpotChanged(spot.id);
      state.stats.packetsProcessed += 1;
      state.stats.wifiLatencyMs = 12 + (state.stats.packetsProcessed % 7);

      state.userCar.mode = 'PARKED';
      state.userCar.parkedSpotId = spot.id;
      state.userCar.targetSpotId = null;
      state.selectedSpotId = spot.id;
      state.recommendedSpotId = null;
      if (state.activeRouteSpotId === spot.id) {
        state.activeRouteSpotId = null;
      }

      const payload = {
        node_id: spot.nodeId,
        spot_id: spot.id,
        distance_cm: confirmedDistance,
        status: 'DOLU'
      };
      addLog(
        'POST',
        `[SIMSEK-PARK] HTTP POST /api/v1/telemetry [${spot.nodeId} | ${spot.id}] — Kullanıcı aracı park etti`,
        payload
      );
      if (activeRzv) {
        addLog('REZERVASYON', `${activeRzv.id} tamamlandı: Şimşek ${spot.id} cebine park etti, sensör DOLU algıladı.`, payload);
      }
      notify(
        'success',
        `Park Tamamlandı (${spot.id})`,
        `Şimşek ${spot.id} cebine park etti! HC-SR04 sensörü 6.2 cm (DOLU, Kırmızı LED) olarak algıladı.`
      );
      emitChange();
      return { ok: true, spotId: spot.id, payload };
    }

    function exitUserCarFromParking() {
      const spotId = state.userCar.parkedSpotId;
      if (!spotId) return { ok: false, reason: 'Araç park hâlinde değil.' };

      const spot = getSpot(spotId);
      state.userCar.parkedSpotId = null;
      state.userCar.targetSpotId = null;
      state.userCar.mode = 'DRIVING_EXIT';

      if (spot) {
        processSensorInput(spotId, 34.0, { source: 'SIMSEK-CIKIS', silentToast: true });
      }
      notify(
        'info',
        `Otoparktan Çıkış Yapılıyor (${spotId})`,
        `${spotId} cebindeki sensör >15 cm (BOŞ, Yeşil LED) güncellendi. Şimşek çıkış şeridine ilerliyor.`
      );
      emitChange();
      return { ok: true, exitedSpotId: spotId };
    }

    function finishUserCarExit() {
      state.userCar.mode = 'AT_ENTRY';
      state.userCar.parkedSpotId = null;
      state.userCar.targetSpotId = null;
      emitChange();
    }

    function runLiveTrafficStep(rngFn) {
      const rand = typeof rngFn === 'function' ? rngFn : Math.random;
      const metrics = computeMetrics(state.spots);
      const roll = rand();
      const protectedIds = new Set([state.userCar.parkedSpotId, state.userCar.targetSpotId].filter(Boolean));
      const eligibleAll = state.spots.filter((s) => !protectedIds.has(s.id));

      if (roll < 0.10 && eligibleAll.length > 0) {
        const spot = eligibleAll[Math.floor(rand() * eligibleAll.length)];
        return { kind: 'NOISE', result: processSensorInput(spot.id, -1.0, { source: 'TRAFIK-SIM', silentToast: true }) };
      }
      if (roll < 0.25 && eligibleAll.length > 0) {
        const spot = eligibleAll[Math.floor(rand() * eligibleAll.length)];
        const d = Number((10.5 + rand() * 4.0).toFixed(1));
        return { kind: 'HYSTERESIS', result: processSensorInput(spot.id, d, { source: 'TRAFIK-SIM', silentToast: true }) };
      }

      const freeSpots = state.spots.filter((s) => s.status === 'BOS' && !protectedIds.has(s.id));
      const occupiedSpots = state.spots.filter((s) => s.status === 'DOLU' && !protectedIds.has(s.id));
      let wantEntry = roll < 0.62;
      if (metrics.free <= 3) wantEntry = false;
      if (metrics.free >= 17) wantEntry = true;

      if (wantEntry && freeSpots.length > 0) {
        const spot = freeSpots[Math.floor(rand() * freeSpots.length)];
        const d = Number((4.8 + rand() * 3.8).toFixed(1));
        return { kind: 'ENTRY', result: processSensorInput(spot.id, d, { source: 'TRAFIK-SIM', silentToast: true }) };
      }
      if (occupiedSpots.length > 0) {
        const spot = occupiedSpots[Math.floor(rand() * occupiedSpots.length)];
        const d = Number((23.0 + rand() * 21.0).toFixed(1));
        return { kind: 'EXIT', result: processSensorInput(spot.id, d, { source: 'TRAFIK-SIM', silentToast: true }) };
      }
      return { kind: 'IDLE', result: null };
    }

    function runTestScenario(scenarioId) {
      const scenario = Data.TEST_SCENARIOS.find((t) => t.id === scenarioId);
      if (!scenario) return null;

      const targetSpot = getSpot(scenario.spotId);
      const beforeStatus = targetSpot ? targetSpot.status : null;
      const res = processSensorInput(scenario.spotId, scenario.distanceCm, { source: scenario.id, silentToast: true });

      let passed = false;
      let observedText = '';

      if (scenario.id === 'TS-04') {
        passed = res.action === 'FILTERED' && res.packetSent === false && res.finalStatus === beforeStatus;
        observedText = `Filtrelendi, paket yok ("${res.finalStatus}" korundu)`;
      } else {
        const expRed = scenario.expectedStatus === 'DOLU';
        const expGreen = scenario.expectedStatus === 'BOS';
        passed =
          res.packetSent === true &&
          res.payload &&
          res.payload.status === scenario.expectedStatus &&
          res.ledRed === expRed &&
          res.ledGreen === expGreen;
        observedText = `${res.ledGreen ? 'Yeşil' : 'Kırmızı'} LED, status: "${res.payload ? res.payload.status : '-'}"`;
      }

      const record = { id: scenario.id, passed, observedText, ranAt: formatTimeStamp().slice(0, 8), result: res };
      state.testResults[scenario.id] = record;
      notify(passed ? 'success' : 'danger', `${scenario.id} (${scenario.name}): ${passed ? 'BAŞARILI' : 'HATA'}`, observedText);
      emitChange();
      return record;
    }

    function resetSystem() {
      reservationSeq = 100;
      state.spots = Data.createInitialSpots('Başlangıç');
      state.reservations = [];
      state.reservationHistory = [];
      state.lastChangedSpotId = null;
      state.selectedSpotId = 'P-08';
      state.recommendedSpotId = null;
      state.activeRouteSpotId = null;
      state.noiseFlashSpotId = null;
      state.decisionCard = null;
      state.testResults = {};
      state.userCar = {
        mode: 'AT_ENTRY',
        parkedSpotId: null,
        targetSpotId: null
      };
      state.stats = {
        packetsProcessed: 1,
        filteredNoiseCount: 0,
        hysteresisCount: 0,
        violationCount: 0,
        guidedVehicles: 21,
        wifiLatencyMs: Data.HARDWARE_POWER_SPECS.baseWifiLatencyMs
      };
      seedInitialLogs();
      notify('info', 'Başlangıç Durumuna Sıfırlandı', '32 Park Cebi (21 Dolu, 11 Boş, 1 Engelli Boş, %65.6) yeniden yüklendi.');
      emitChange();
    }

    seedInitialLogs();

    return {
      state,
      getSpot,
      getMetrics: () => computeMetrics(state.spots),
      reserveSpot,
      confirmReservationArrival,
      parkUserCarAt,
      exitUserCarFromParking,
      finishUserCarExit,
      cancelReservation,
      speedUpReservation,
      tickReservations,
      processSensorInput,
      recommendNearestSpot,
      runLiveTrafficStep,
      runTestScenario,
      resetSystem,
      clearLogs: () => { state.logs = []; emitChange(); },
      addLog
    };
  }

  /* ========================================================================
     2. ZARİF INLINE SVG İKONLAR
     ======================================================================== */

  function simsekTopSvg(orientation) {
    return Data.buildSimsekTopSvg(orientation);
  }

  function carTopSvg(color, isBottom) {
    const tr = isBottom ? 'transform="rotate(180 18 22)"' : '';
    return `
      <svg viewBox="0 0 36 44" width="23" height="33" fill="none" aria-hidden="true">
        <g ${tr}>
          <rect x="6" y="3" width="24" height="38" rx="7.5" fill="${color}" />
          <rect x="9" y="10" width="18" height="8" rx="2.5" fill="#E2E8F0" opacity="0.92" />
          <rect x="10" y="28" width="16" height="5.5" rx="2" fill="#CBD5E1" opacity="0.82" />
          <rect x="9" y="4" width="5" height="2" rx="1" fill="#FEF08A" />
          <rect x="22" y="4" width="5" height="2" rx="1" fill="#FEF08A" />
          <rect x="9" y="38" width="5" height="2" rx="1" fill="#FCA5A5" />
          <rect x="22" y="38" width="5" height="2" rx="1" fill="#FCA5A5" />
        </g>
      </svg>`;
  }

  function wheelchairMiniSvg() {
    return `
      <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="10.5" cy="5.5" r="1.8" fill="currentColor" stroke="none" />
        <path d="M10.5 9v5.5h5.2l1.8 4.2M10.5 11.5h4.2M8.5 13.5a4.5 4.5 0 1 0 5.4 5.2" />
      </svg>`;
  }

  function freeLedRingSvg(isDisabled) {
    if (isDisabled) {
      return `
        <svg class="free-led-svg free-led-svg--blue" viewBox="0 0 30 30" width="24" height="24" fill="none" aria-hidden="true">
          <circle cx="15" cy="15" r="12" fill="#7DD3FC" opacity="0.45" />
          <circle cx="15" cy="15" r="8.5" fill="#E0F2FE" stroke="#2563EB" stroke-width="2" />
          <circle cx="15" cy="15" r="3.9" fill="#0284C7" />
        </svg>`;
    }
    return `
      <svg class="free-led-svg" viewBox="0 0 30 30" width="24" height="24" fill="none" aria-hidden="true">
        <circle cx="15" cy="15" r="12" fill="#86EFAC" opacity="0.38" />
        <circle cx="15" cy="15" r="8.5" fill="#DCFCE7" stroke="#16A34A" stroke-width="2" />
        <circle cx="15" cy="15" r="3.8" fill="#22C55E" />
      </svg>`;
  }

  function reservedRingSvg() {
    return `
      <svg viewBox="0 0 30 30" width="24" height="24" fill="none" aria-hidden="true">
        <circle cx="15" cy="15" r="12" fill="#FDE68A" opacity="0.4" />
        <circle cx="15" cy="15" r="8.5" fill="#FEF3C7" stroke="#D97706" stroke-width="2" />
        <path d="M15 10.5V15l3 1.8" stroke="#B45309" stroke-width="2" stroke-linecap="round" />
      </svg>`;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ========================================================================
     3. TARAYICI ARAYÜZÜ & CANLI GÖRSELLEŞTİRME MOTORU
     ======================================================================== */

  function initBrowserApp() {
    if (typeof document === 'undefined') return;

    const toastContainer = document.getElementById('toast-container');
    let barrierTimer = null;
    let trafficTimer = null;
    let pendingDemoTimer = null;
    let noiseFlashTimer = null;
    let lastSelectSignature = '';
    let activeLightboxIndex = -1;
    let welcomeStepIdx = 0;
    let carAnimToken = 0;
    let carRafId = null;
    let bubbleTimer = null;
    let currentCarPose = { x: 0, y: 0, angleDeg: 0 };

    function showToast(type, title, body) {
      if (!toastContainer) return;
      const el = document.createElement('div');
      el.className = `toast toast--${type || 'info'}`;
      el.innerHTML = `
        <div>
          <p class="toast__title">${escapeHtml(title)}</p>
          <p class="toast__body">${escapeHtml(body)}</p>
        </div>
        <button type="button" class="toast__close" aria-label="Bildirimi kapat">&times;</button>
      `;
      const removeToast = () => { if (el.parentNode) el.parentNode.removeChild(el); };
      el.querySelector('.toast__close').addEventListener('click', removeToast);
      toastContainer.prepend(el);
      while (toastContainer.children.length > 4) toastContainer.removeChild(toastContainer.lastChild);
      setTimeout(removeToast, type === 'danger' ? 9000 : 5000);
    }

    function openEntryBarrier(durationMs) {
      const barrier = document.getElementById('entry-barrier');
      const stateText = document.getElementById('barrier-state-text');
      if (!barrier) return;
      barrier.classList.add('is-open');
      if (stateText) {
        stateText.textContent = 'AÇIK';
        stateText.classList.add('is-open');
      }
      if (barrierTimer) clearTimeout(barrierTimer);
      barrierTimer = setTimeout(() => {
        barrier.classList.remove('is-open');
        if (stateText) {
          stateText.textContent = 'HAZIR';
          stateText.classList.remove('is-open');
        }
      }, durationMs || 4200);
    }

    function triggerNoiseFlash(spotId) {
      if (noiseFlashTimer) clearTimeout(noiseFlashTimer);
      noiseFlashTimer = setTimeout(() => {
        if (engine.state.noiseFlashSpotId === spotId) {
          engine.state.noiseFlashSpotId = null;
          const btn = document.querySelector(`.spot-bay[data-spot-id="${spotId}"]`);
          if (btn) btn.classList.remove('is-noise-flash');
        }
      }, 2200);
    }

    const engine = createParkingEngine({
      onNotify: showToast,
      onChange: () => renderAll(),
      onTick: () => updateCountdownDisplays(),
      onBarrierOpen: openEntryBarrier,
      onNoiseFlash: triggerNoiseFlash
    });

    function updateCountdownDisplays() {
      for (const rzv of engine.state.reservations) {
        const text = formatCountdown(rzv.remainingSeconds);
        const urgent = rzv.remainingSeconds <= 15;
        document.querySelectorAll(`[data-rzv-clock="${rzv.id}"]`).forEach((el) => {
          el.textContent = text;
          if (el.classList.contains('countdown-clock')) {
            el.classList.toggle('countdown-clock--urgent', urgent);
          }
        });
      }
    }

    function stopLiveTraffic(silent) {
      engine.state.traffic.running = false;
      if (trafficTimer) { clearInterval(trafficTimer); trafficTimer = null; }
      updateTrafficUi();
      if (!silent) showToast('info', 'Canlı Trafik Durduruldu', 'Otomatik araç ve sensör akışı duraklatıldı.');
    }

    function startLiveTraffic() {
      if (trafficTimer) clearInterval(trafficTimer);
      engine.state.traffic.running = true;
      trafficTimer = setInterval(() => engine.runLiveTrafficStep(), 2600);
      updateTrafficUi();
      showToast('success', 'Canlı Trafik Başlatıldı', 'Her 2.6 saniyede gerçekçi giriş/çıkış, histerezis ve yankı olayı üretiliyor.');
    }

    function updateTrafficUi() {
      const btn = document.getElementById('btn-toggle-traffic');
      const lbl = document.getElementById('traffic-btn-label');
      if (btn) {
        btn.classList.toggle('is-running', engine.state.traffic.running);
        btn.setAttribute('aria-pressed', String(engine.state.traffic.running));
      }
      if (lbl) lbl.textContent = engine.state.traffic.running ? 'Canlı Trafik: Açık' : 'Canlı Trafik';
    }

    function closeDemoMenu() {
      const dd = document.getElementById('demo-dropdown');
      const btn = document.getElementById('btn-demo-menu');
      if (dd) dd.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    /* ----------------------------------------------------------------------
       AÇILIŞ KARŞILAMA EKRANI VE "ŞİMŞEK" 8 ADIMLIK GÖRSELLİ REHBER TURU
       ---------------------------------------------------------------------- */
    function wireImgFallback(imgId, fallbackId) {
      const img = document.getElementById(imgId);
      const fb = document.getElementById(fallbackId);
      if (!img || !fb) return;
      const activate = () => {
        img.hidden = true;
        fb.hidden = false;
      };
      img.addEventListener('error', activate);
      if (img.complete && img.naturalWidth === 0) activate();
    }

    function initWelcomeTour() {
      const fallbackMount = document.getElementById('welcome-mascot-mount');
      if (fallbackMount) fallbackMount.innerHTML = Data.SIMSEK_MASCOT_SVG;

      // Gerçek görseller yüklenemezse yedek inline SVG otomatik devreye girer
      wireImgFallback('welcome-hero-img', 'welcome-mascot-mount');
      wireImgFallback('header-bozok-logo', 'header-bozok-fallback');
      wireImgFallback('welcome-bozok-logo', 'welcome-bozok-fallback');

      const sub = document.getElementById('welcome-intro-subtitle');
      if (sub) sub.textContent = Data.WELCOME_INTRO_SUBTITLE;

      const dotsWrap = document.getElementById('welcome-step-dots');
      if (dotsWrap) {
        dotsWrap.innerHTML = Data.WELCOME_TOUR_STEPS.map(
          (s, idx) => `<button type="button" class="speech-dot" data-welcome-step="${idx}" title="Adım ${s.step}: ${escapeHtml(s.title)}" aria-label="Adım ${s.step}: ${escapeHtml(s.title)}"></button>`
        ).join('');
        dotsWrap.querySelectorAll('.speech-dot').forEach((dot) => {
          dot.addEventListener('click', () => {
            welcomeStepIdx = Number(dot.dataset.welcomeStep);
            renderWelcomeStep(true);
          });
        });
      }

      renderWelcomeStep(false);
    }

    function renderWelcomeStep(animateTransition) {
      const steps = Data.WELCOME_TOUR_STEPS;
      const cur = steps[welcomeStepIdx] || steps[0];
      const counterEl = document.getElementById('welcome-step-counter');
      const topicEl = document.getElementById('welcome-step-topic');
      const progressFill = document.getElementById('welcome-progress-fill');
      const bodyWrap = document.getElementById('welcome-speech-body');
      const titleEl = document.getElementById('welcome-step-title');
      const textEl = document.getElementById('welcome-step-text');
      const previewEl = document.getElementById('welcome-preview-stage');
      const examplesEl = document.getElementById('welcome-step-examples');
      const summaryEl = document.getElementById('welcome-step-summary');
      const prevBtn = document.getElementById('btn-welcome-prev');
      const nextBtn = document.getElementById('btn-welcome-next');
      const startBtn = document.getElementById('btn-welcome-start');

      if (counterEl) counterEl.textContent = `Adım ${cur.step} / ${steps.length}`;
      if (topicEl) topicEl.textContent = cur.topic || '';
      if (progressFill) {
        const pct = ((welcomeStepIdx + 1) / steps.length) * 100;
        progressFill.style.width = `${pct.toFixed(1)}%`;
      }
      if (titleEl) titleEl.textContent = cur.title;
      if (textEl) textEl.textContent = cur.text;
      if (previewEl) previewEl.innerHTML = Data.renderWelcomeStepPreview(cur.step);
      if (examplesEl) {
        const exList = Array.isArray(cur.examples) ? cur.examples : [];
        examplesEl.innerHTML = exList
          .map(
            (ex, idx) => `
              <li class="welcome-example-item">
                <span class="example-num-pill">Örnek ${idx + 1}:</span>
                <span>${escapeHtml(ex)}</span>
              </li>
            `
          )
          .join('');
      }
      if (summaryEl) summaryEl.textContent = cur.summary || '';

      if (bodyWrap) bodyWrap.scrollTop = 0;

      if (animateTransition && bodyWrap) {
        bodyWrap.classList.remove('is-animating');
        void bodyWrap.offsetWidth;
        bodyWrap.classList.add('is-animating');
      }

      if (prevBtn) prevBtn.disabled = welcomeStepIdx === 0;
      const isLast = welcomeStepIdx === steps.length - 1;
      if (nextBtn) nextBtn.hidden = isLast;
      if (startBtn) startBtn.hidden = !isLast;

      document.querySelectorAll('.speech-dot').forEach((dot, idx) => {
        dot.classList.toggle('is-active', idx === welcomeStepIdx);
        dot.classList.toggle('is-done', idx < welcomeStepIdx);
      });
    }

    function openWelcomeOverlay() {
      const overlay = document.getElementById('welcome-overlay');
      if (!overlay) return;
      welcomeStepIdx = 0;
      renderWelcomeStep(false);
      overlay.classList.remove('is-closing');
      overlay.hidden = false;
    }

    function closeWelcomeOverlay(withGreeting) {
      const overlay = document.getElementById('welcome-overlay');
      if (!overlay || overlay.hidden) return;
      overlay.classList.add('is-closing');
      setTimeout(() => {
        overlay.hidden = true;
        overlay.classList.remove('is-closing');
        if (withGreeting) {
          switchTab('map');
          requestAnimationFrame(() => {
            placeSimsekAtRest();
            const actor = document.getElementById('simsek-car-actor');
            if (actor) {
              actor.classList.remove('is-greet');
              void actor.offsetWidth;
              actor.classList.add('is-greet');
            }
            showSimsekBubble('Vroom! Girişte hazırım — yeşil bir yere tıkla ya da öneri al, gidelim!', 4600);
          });
        }
      }, 240);
    }

    /* ----------------------------------------------------------------------
       CANLI KULLANICI ARACI "ŞİMŞEK" — KONUM, KONUŞMA BALONU & ROTA SÜRÜŞÜ
       ---------------------------------------------------------------------- */
    function cancelCarAnimation() {
      carAnimToken += 1;
      if (carRafId) {
        cancelAnimationFrame(carRafId);
        carRafId = null;
      }
      const actor = document.getElementById('simsek-car-actor');
      if (actor) actor.classList.remove('is-driving');
    }

    function getPlanMetricsRel() {
      const plan = document.getElementById('parking-site-plan');
      if (!plan) return null;
      const pr = plan.getBoundingClientRect();
      if (pr.width < 10 || pr.height < 10) return null;
      const rel = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left - pr.left,
          right: r.right - pr.left,
          top: r.top - pr.top,
          bottom: r.bottom - pr.top,
          w: r.width,
          h: r.height,
          cx: r.left - pr.left + r.width / 2,
          cy: r.top - pr.top + r.height / 2
        };
      };
      return { plan, width: pr.width, height: pr.height, rel };
    }

    function setSimsekPose(x, y, angleDeg) {
      currentCarPose = { x, y, angleDeg };
      const actor = document.getElementById('simsek-car-actor');
      const rot = document.getElementById('simsek-car-rotator');
      if (actor) actor.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      if (rot) rot.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
      positionSimsekBubble(x, y);
    }

    function positionSimsekBubble(x, y) {
      const bubble = document.getElementById('simsek-map-bubble');
      const pm = getPlanMetricsRel();
      if (!bubble || bubble.hidden || !pm) return;
      const clampedX = Math.max(130, Math.min(pm.width - 130, x));
      const clampedY = Math.max(58, y);
      bubble.style.left = `${clampedX.toFixed(1)}px`;
      bubble.style.top = `${clampedY.toFixed(1)}px`;
    }

    function showSimsekBubble(text, durationMs, anchorSpotId) {
      const bubble = document.getElementById('simsek-map-bubble');
      if (!bubble) return;
      bubble.textContent = text;
      bubble.hidden = false;

      const pm = getPlanMetricsRel();
      if (pm && anchorSpotId) {
        const sR = pm.rel(pm.plan.querySelector(`.spot-bay[data-spot-id="${anchorSpotId}"]`));
        if (sR) positionSimsekBubble(sR.cx, sR.top + 8);
      } else {
        positionSimsekBubble(currentCarPose.x, currentCarPose.y);
      }

      if (bubbleTimer) clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => {
        bubble.hidden = true;
      }, durationMs || 4200);
    }

    function placeSimsekAtRest() {
      const actor = document.getElementById('simsek-car-actor');
      const rot = document.getElementById('simsek-car-rotator');
      if (!actor || !rot) return;
      if (!rot.innerHTML) rot.innerHTML = simsekTopSvg('right');

      const mode = engine.state.userCar.mode;
      if (mode === 'DRIVING_TO_SPOT' || mode === 'DRIVING_EXIT') {
        actor.hidden = false;
        return;
      }
      if (mode === 'PARKED') {
        // Park hâlindeyken Şimşek doğrudan park cebinin içinde render edilir
        actor.hidden = true;
        const pm = getPlanMetricsRel();
        if (pm && engine.state.userCar.parkedSpotId) {
          const sR = pm.rel(pm.plan.querySelector(`.spot-bay[data-spot-id="${engine.state.userCar.parkedSpotId}"]`));
          if (sR) {
            currentCarPose = { x: sR.cx, y: sR.cy, angleDeg: 0 };
            positionSimsekBubble(sR.cx, sR.top + 8);
          }
        }
        return;
      }

      // AT_ENTRY: Sol açık siyah asfalt şeridinde, üst tabelalar ve bariyerle çakışmadan hazır
      const pm = getPlanMetricsRel();
      if (!pm) return;
      const eR = pm.rel(document.getElementById('map-entry-portal'));
      const bayR = pm.rel(document.getElementById('entry-asphalt-bay'));
      const cR = pm.rel(document.getElementById('map-corridor'));
      if (!eR || !cR) return;
      actor.hidden = false;
      actor.classList.remove('is-driving');
      const restX = bayR ? bayR.left + Math.min(82, bayR.w * 0.44) : eR.left + 82;
      const restY = bayR ? bayR.cy + 2 : cR.cy;
      setSimsekPose(restX, restY, 0);
    }

    function buildDrivePathToSpot(spotId, customStartX) {
      const pm = getPlanMetricsRel();
      if (!pm) return null;
      const spot = engine.getSpot(spotId);
      const sR = pm.rel(pm.plan.querySelector(`.spot-bay[data-spot-id="${spotId}"]`));
      const eR = pm.rel(document.getElementById('map-entry-portal'));
      const bayR = pm.rel(document.getElementById('entry-asphalt-bay'));
      const cR = pm.rel(document.getElementById('map-corridor'));
      if (!spot || !sR || !eR || !cR) return null;

      const defaultStartX = bayR ? bayR.left + Math.min(82, bayR.w * 0.44) : eR.left + 82;
      const startX = typeof customStartX === 'number' ? customStartX : defaultStartX;
      const laneY = bayR ? bayR.cy + 2 : cR.cy;
      const isTop = spot.row === 'UST';
      const dx = sR.cx - startX;
      const turnR = Math.min(20, Math.max(8, Math.abs(dx) * 0.25));
      const sign = dx >= 0 ? 1 : -1;
      const turnStartX = sR.cx - sign * turnR;
      const turnCornerY = isTop ? laneY - turnR : laneY + turnR;

      return `M ${startX} ${laneY} L ${turnStartX} ${laneY} Q ${sR.cx} ${laneY} ${sR.cx} ${turnCornerY} L ${sR.cx} ${sR.cy}`;
    }

    function buildExitPathFromSpot(spotId) {
      const pm = getPlanMetricsRel();
      if (!pm) return null;
      const spot = engine.getSpot(spotId);
      const sR = pm.rel(pm.plan.querySelector(`.spot-bay[data-spot-id="${spotId}"]`));
      const bayR = pm.rel(document.getElementById('entry-asphalt-bay'));
      const cR = pm.rel(document.getElementById('map-corridor'));
      const exitEl = pm.plan.querySelector('.corridor-portal--exit');
      const xR = pm.rel(exitEl);
      if (!spot || !sR || !cR || !xR) return null;

      const laneY = bayR ? bayR.cy + 2 : cR.cy;
      const isTop = spot.row === 'UST';
      const turnR = 18;
      const preTurnY = isTop ? laneY - turnR : laneY + turnR;
      const endX = xR.right - 14;
      return `M ${sR.cx} ${sR.cy} L ${sR.cx} ${preTurnY} Q ${sR.cx} ${laneY} ${Math.min(endX, sR.cx + turnR)} ${laneY} L ${endX} ${laneY}`;
    }

    function animateCarAlongSvgPath(pathD, durationMs, stopAtFraction, onComplete) {
      const svg = document.getElementById('map-route-svg');
      const actor = document.getElementById('simsek-car-actor');
      const rot = document.getElementById('simsek-car-rotator');
      if (!svg || !actor || !rot || !pathD) {
        if (onComplete) onComplete(currentCarPose);
        return;
      }

      cancelCarAnimation();
      const myToken = carAnimToken;
      if (!rot.innerHTML) rot.innerHTML = simsekTopSvg('right');
      actor.hidden = false;
      actor.classList.add('is-driving');

      const tempPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      tempPath.setAttribute('d', pathD);
      tempPath.setAttribute('fill', 'none');
      tempPath.setAttribute('stroke', 'none');
      svg.appendChild(tempPath);

      const totalLen = tempPath.getTotalLength();
      const targetLen = totalLen * (typeof stopAtFraction === 'number' ? stopAtFraction : 1);
      const startTs = performance.now();

      function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      }

      function frame(now) {
        if (myToken !== carAnimToken) {
          if (tempPath.parentNode) tempPath.parentNode.removeChild(tempPath);
          return;
        }
        const rawT = Math.min(1, (now - startTs) / Math.max(200, durationMs));
        const eased = easeInOutCubic(rawT);
        const dist = targetLen * eased;
        const pt = tempPath.getPointAtLength(dist);
        const pPrev = tempPath.getPointAtLength(Math.max(0, dist - 4));
        const pNext = tempPath.getPointAtLength(Math.min(totalLen, dist + 4));
        const angle = (Math.atan2(pNext.y - pPrev.y, pNext.x - pPrev.x) * 180) / Math.PI;
        setSimsekPose(pt.x, pt.y, angle);

        if (rawT < 1) {
          carRafId = requestAnimationFrame(frame);
        } else {
          carRafId = null;
          actor.classList.remove('is-driving');
          if (tempPath.parentNode) tempPath.parentNode.removeChild(tempPath);
          if (onComplete) onComplete({ x: pt.x, y: pt.y, angleDeg: angle });
        }
      }

      carRafId = requestAnimationFrame(frame);
    }

    function driveAndParkAt(spotId, reservationId) {
      if (engine.state.userCar.mode === 'DRIVING_TO_SPOT' || engine.state.userCar.mode === 'DRIVING_EXIT') {
        return;
      }
      if (engine.state.userCar.mode === 'PARKED') {
        showToast(
          'warning',
          `Aracınız Zaten ${engine.state.userCar.parkedSpotId} Cebinde`,
          'Yeni bir yere park etmeden önce sağ panelden "Otoparktan Çıkış Yap" düğmesine basın.'
        );
        return;
      }

      const spot = engine.getSpot(spotId);
      if (!spot || (spot.status !== 'BOS' && spot.status !== 'REZERVE')) return;

      switchTab('map');
      engine.state.userCar.mode = 'DRIVING_TO_SPOT';
      engine.state.userCar.targetSpotId = spotId;
      engine.state.activeRouteSpotId = spotId;
      openEntryBarrier(3600);
      renderAll();

      requestAnimationFrame(() => {
        const pathD = buildDrivePathToSpot(spotId);
        showSimsekBubble(`Gidiyoruz! ${spotId} cebine sürüyorum...`, 2400);
        animateCarAlongSvgPath(pathD, 1550, 1, () => {
          engine.parkUserCarAt(spotId, reservationId);
          requestAnimationFrame(() => {
            showSimsekBubble('Ka-chow! Park tamam, sensör bizi algıladı!', 4800, spotId);
          });
        });
      });
    }

    function driveOutOfParking() {
      if (engine.state.userCar.mode !== 'PARKED' || !engine.state.userCar.parkedSpotId) return;
      const leavingSpotId = engine.state.userCar.parkedSpotId;

      switchTab('map');
      const exitPathD = buildExitPathFromSpot(leavingSpotId);
      engine.exitUserCarFromParking();

      requestAnimationFrame(() => {
        showSimsekBubble('Görüşürüz! Çıkış şeridine ilerliyorum...', 2200);
        animateCarAlongSvgPath(exitPathD, 1450, 1, () => {
          engine.finishUserCarExit();
          requestAnimationFrame(() => {
            placeSimsekAtRest();
            showSimsekBubble('Çıkış tamam! Tekrar girişte hazırım.', 3400);
          });
        });
      });
    }

    function runJuryDemo(demoKey) {
      closeDemoMenu();
      cancelCarAnimation();
      if (pendingDemoTimer) { clearTimeout(pendingDemoTimer); pendingDemoTimer = null; }

      if (demoKey === 'recommend-reserve') {
        switchTab('map');
        if (engine.state.userCar.mode === 'PARKED') {
          engine.exitUserCarFromParking();
          engine.finishUserCarExit();
        }
        const best = engine.recommendNearestSpot('STANDART') || engine.recommendNearestSpot('ENGELLI');
        if (!best) return;
        pendingDemoTimer = setTimeout(() => {
          engine.reserveSpot(best.id, { silentToast: true });
          showSimsekBubble(`${best.id} ayrıldı! 'Sür ve Park Et'e bas, gidelim!`, 4800);
          showToast(
            'success',
            `Demo 1: Akıllı Öneri & Rezervasyon (${best.id})`,
            `Maliyet ${computeSpotCost(best)} ile en iyi cep seçildi, bariyer açıldı, sürüş/yaya rotası ve 15:00 sayaç başlatıldı.`
          );
        }, 380);
        return;
      }

      if (demoKey === 'violation') {
        switchTab('map');
        if (engine.state.userCar.mode === 'PARKED') {
          engine.exitUserCarFromParking();
          engine.finishUserCarExit();
        }
        let target = findNearestFreeSpot(engine.state.spots, 'STANDART', null);
        if (!target) {
          engine.resetSystem();
          target = findNearestFreeSpot(engine.state.spots, 'STANDART', null);
        }
        const rzvRes = engine.reserveSpot(target.id, { silentToast: true });
        if (!rzvRes.ok) return;

        engine.state.userCar.mode = 'DRIVING_TO_SPOT';
        engine.state.userCar.targetSpotId = target.id;
        openEntryBarrier(5200);
        renderAll();

        showToast(
          'warning',
          `Demo 2: Yetkisiz Park İhlali (${target.id})`,
          `Şimşek ${target.id} cebine doğru ilerlerken başka bir araç onaysız giriş yapacak...`
        );

        requestAnimationFrame(() => {
          const pathToOld = buildDrivePathToSpot(target.id);
          showSimsekBubble(`${target.id} cebine doğru ilerliyorum...`, 1800);
          // Koridorun başında (~%28) durakla ki P-04 ve P-10 tek yönlü akışta ileride kalsın
          animateCarAlongSvgPath(pathToOld, 900, 0.28, (pausedPose) => {
            // Standart gri araç hedef cebe onaysız girer -> ihlal + otomatik yeni cep aktarımı!
            const violRes = engine.processSensorInput(target.id, 6.2, { source: 'JURI-IHLAL' });
            showSimsekBubble('Eyvah! Biri bizim yere park etmiş, hemen yeni boş yere yöneliyorum!', 3200);

            const newSpotId = violRes.transferredTo;
            if (!newSpotId) {
              engine.state.userCar.mode = 'AT_ENTRY';
              engine.state.userCar.targetSpotId = null;
              renderAll();
              return;
            }

            engine.state.userCar.targetSpotId = newSpotId;
            pendingDemoTimer = setTimeout(() => {
              const reroutePath = buildDrivePathToSpot(newSpotId, pausedPose.x);
              animateCarAlongSvgPath(reroutePath, 1450, 1, () => {
                const activeRzv = engine.state.reservations.find((r) => r.spotId === newSpotId);
                engine.parkUserCarAt(newSpotId, activeRzv ? activeRzv.id : null);
                requestAnimationFrame(() => {
                  showSimsekBubble('Ka-chow! Park tamam, sensör bizi algıladı!', 5000, newSpotId);
                });
              });
            }, 1450);
          });
        });
        return;
      }

      if (demoKey === 'noise-filter') {
        switchTab('map');
        const targetId = 'P-04';
        engine.state.selectedSpotId = targetId;
        const spotSelect = document.getElementById('sim-spot-select');
        if (spotSelect) spotSelect.value = targetId;
        setSimulatorDistance(-1.0);
        engine.processSensorInput(targetId, -1.0, { source: 'JURI-FILTRE' });
        return;
      }

      if (demoKey === 'timeout-5s') {
        switchTab('map');
        let active = engine.state.reservations[0];
        if (!active) {
          let freeSpot = findNearestFreeSpot(engine.state.spots, 'STANDART', null);
          if (!freeSpot) {
            engine.resetSystem();
            freeSpot = findNearestFreeSpot(engine.state.spots, 'STANDART', null);
          }
          active = engine.reserveSpot(freeSpot.id, { silentToast: true }).reservation;
        }
        if (active) {
          engine.speedUpReservation(active.id, 5);
          showToast('warning', `Demo 4: 5 sn Hızlı Zaman Aşımı (${active.spotId})`, `${active.spotId} geri sayımı 00:05 sn’ye çekildi. Süre bitince otomatik BOŞ’a dönecek.`);
        }
      }
    }

    globalScope.ParkingApp = {
      engine,
      computeMetrics,
      computeSpotCost,
      rankCandidateSpots,
      evaluateSensorReading,
      findNearestFreeSpot,
      runJuryDemo,
      driveAndParkAt,
      driveOutOfParking,
      openWelcomeOverlay
    };

    initWelcomeTour();
    renderStaticSections();
    populateSimulatorSpotSelect();
    bindEvents();
    renderAll();

    setInterval(() => engine.tickReservations(), 1000);

    const sitePlanEl = document.getElementById('parking-site-plan');
    if (typeof ResizeObserver !== 'undefined' && sitePlanEl) {
      new ResizeObserver(() => {
        renderMapOverlays();
        placeSimsekAtRest();
      }).observe(sitePlanEl);
    } else {
      window.addEventListener('resize', () => {
        renderMapOverlays();
        placeSimsekAtRest();
      });
    }

    /* ----------------------------------------------------------------------
       STATİK BÖLÜMLER
       ---------------------------------------------------------------------- */
    function renderStaticSections() {
      const cppEl = document.getElementById('esp32-cpp-code');
      if (cppEl) cppEl.textContent = Data.ESP32_CPP_CODE;

      const layersGrid = document.getElementById('about-layers-grid');
      if (layersGrid) {
        layersGrid.innerHTML = Data.ARCHITECTURE_LAYERS.map(
          (layer) => `
            <article class="layer-card">
              <div class="layer-card__top">
                <span class="layer-num">KATMAN ${layer.step}</span>
                <span class="layer-badge">${escapeHtml(layer.badge)}</span>
              </div>
              <h4>${escapeHtml(layer.title)}</h4>
              <p>${escapeHtml(layer.summary)}</p>
              <ul>${layer.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
            </article>
          `
        ).join('');
      }

      const flowEl = document.getElementById('about-dataflow');
      if (flowEl) {
        flowEl.innerHTML = Data.DATA_FLOW_STEPS.map((step, idx) => {
          const arrow = idx < Data.DATA_FLOW_STEPS.length - 1 ? '<div class="flow-arrow" aria-hidden="true">&rarr;</div>' : '';
          return `
            <div class="flow-step">
              <span class="flow-step__idx">${escapeHtml(step.index)}</span>
              <strong>${escapeHtml(step.title)}</strong>
              <span class="flow-step__sub">${escapeHtml(step.subtitle)}</span>
              <p>${escapeHtml(step.detail)}</p>
            </div>
            ${arrow}
          `;
        }).join('');
      }

      const teamBody = document.getElementById('about-team-body');
      if (teamBody) {
        teamBody.innerHTML = Data.TEAM_MEMBERS.map(
          (m) => `
            <tr>
              <td><strong>${escapeHtml(m.name)}</strong></td>
              <td><code>${escapeHtml(m.studentId)}</code></td>
              <td>${escapeHtml(m.department)}</td>
              <td>${escapeHtml(m.role)}</td>
            </tr>
          `
        ).join('');
      }
    }

    function populateSimulatorSpotSelect() {
      const select = document.getElementById('sim-spot-select');
      if (!select) return;
      const sig = engine.state.spots.map((s) => s.status).join(',');
      if (sig === lastSelectSignature && select.options.length > 0) return;
      lastSelectSignature = sig;
      const prev = select.value || 'P-04';

      select.innerHTML = Data.ESP32_NODES.map((node) => {
        const opts = engine.state.spots
          .filter((s) => s.nodeId === node.id)
          .map((s) => `<option value="${s.id}">${s.id} (${s.type === 'ENGELLI' ? 'Engelli' : 'Standart'}) — ${s.status === 'BOS' ? 'BOŞ' : s.status}</option>`)
          .join('');
        return `<optgroup label="${node.id} (${node.rangeLabel})">${opts}</optgroup>`;
      }).join('');
      select.value = prev;
    }

    /* ----------------------------------------------------------------------
       OLAY DİNLEYİCİLERİ
       ---------------------------------------------------------------------- */
    function bindEvents() {
      // Tüm Etkileşimli Butonlarda Tıklama Noktasından Yayılan Dairesel Dalga (Ripple)
      document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('.btn, .tab-btn, .tool-btn, .welcome-skip-btn');
        if (!btn || btn.disabled) return;
        const rect = btn.getBoundingClientRect();
        const size = Math.max(rect.width, rect.height);
        const ripple = document.createElement('span');
        ripple.className = 'btn-ripple';
        ripple.style.width = `${size}px`;
        ripple.style.height = `${size}px`;
        ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
        ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
        btn.appendChild(ripple);
        setTimeout(() => { if (ripple.parentNode) ripple.parentNode.removeChild(ripple); }, 560);
      });

      // 5 Ana Sekme
      document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
      });

      // Canlı Trafik Aç/Kapa
      const trafficBtn = document.getElementById('btn-toggle-traffic');
      if (trafficBtn) {
        trafficBtn.addEventListener('click', () => {
          if (engine.state.traffic.running) stopLiveTraffic(false);
          else startLiveTraffic();
        });
      }

      // Jüri Demoları Açılır Menüsü
      const demoMenuBtn = document.getElementById('btn-demo-menu');
      const demoDropdown = document.getElementById('demo-dropdown');
      if (demoMenuBtn && demoDropdown) {
        demoMenuBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const willOpen = demoDropdown.hidden;
          demoDropdown.hidden = !willOpen;
          demoMenuBtn.setAttribute('aria-expanded', String(willOpen));
        });
        document.addEventListener('click', (e) => {
          const wrap = document.getElementById('demo-dropdown-wrap');
          if (wrap && !wrap.contains(e.target)) closeDemoMenu();
        });
      }

      document.querySelectorAll('[data-demo]').forEach((btn) => {
        btn.addEventListener('click', () => runJuryDemo(btn.dataset.demo));
      });

      const resetBtn = document.getElementById('btn-reset-system');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          closeDemoMenu();
          cancelCarAnimation();
          if (pendingDemoTimer) clearTimeout(pendingDemoTimer);
          stopLiveTraffic(true);
          engine.resetSystem();
          const select = document.getElementById('sim-spot-select');
          if (select) select.value = 'P-04';
          setSimulatorDistance(28.5);
          requestAnimationFrame(() => placeSimsekAtRest());
        });
      }

      // Açılış Karşılama & Rehber Butonları
      const openGuideBtn = document.getElementById('btn-open-guide');
      if (openGuideBtn) openGuideBtn.addEventListener('click', openWelcomeOverlay);
      const skipWelcomeBtn = document.getElementById('btn-skip-welcome');
      if (skipWelcomeBtn) skipWelcomeBtn.addEventListener('click', () => closeWelcomeOverlay(true));
      const passWelcomeBtn = document.getElementById('btn-pass-welcome');
      if (passWelcomeBtn) passWelcomeBtn.addEventListener('click', () => closeWelcomeOverlay(true));
      const welcomePrevBtn = document.getElementById('btn-welcome-prev');
      if (welcomePrevBtn) {
        welcomePrevBtn.addEventListener('click', () => {
          if (welcomeStepIdx > 0) { welcomeStepIdx -= 1; renderWelcomeStep(true); }
        });
      }
      const welcomeNextBtn = document.getElementById('btn-welcome-next');
      if (welcomeNextBtn) {
        welcomeNextBtn.addEventListener('click', () => {
          if (welcomeStepIdx < Data.WELCOME_TOUR_STEPS.length - 1) { welcomeStepIdx += 1; renderWelcomeStep(true); }
        });
      }
      const welcomeStartBtn = document.getElementById('btn-welcome-start');
      if (welcomeStartBtn) welcomeStartBtn.addEventListener('click', () => closeWelcomeOverlay(true));

      // QR Modal
      const openQrBtn = document.getElementById('btn-open-qr');
      if (openQrBtn) openQrBtn.addEventListener('click', openQrModal);
      const closeQrBtn = document.getElementById('btn-close-qr');
      if (closeQrBtn) closeQrBtn.addEventListener('click', closeQrModal);
      const qrBackdrop = document.getElementById('qr-modal');
      if (qrBackdrop) {
        qrBackdrop.addEventListener('click', (e) => { if (e.target === qrBackdrop) closeQrModal(); });
      }
      const qrInput = document.getElementById('qr-url-input');
      if (qrInput) qrInput.addEventListener('input', () => renderQrCode(qrInput.value));
      const copyQrBtn = document.getElementById('btn-copy-qr-url');
      if (copyQrBtn) {
        copyQrBtn.addEventListener('click', () => {
          const val = (qrInput ? qrInput.value : '').trim();
          copyTextToClipboard(val, 'Link Kopyalandı', val);
        });
      }
      const currQrBtn = document.getElementById('btn-qr-current-url');
      if (currQrBtn) {
        currQrBtn.addEventListener('click', () => {
          const url = getDefaultShareUrl();
          if (qrInput) qrInput.value = url;
          renderQrCode(url);
        });
      }

      // Lightbox Kontrolleri
      const lbPrev = document.getElementById('btn-lightbox-prev');
      const lbNext = document.getElementById('btn-lightbox-next');
      const lbClose = document.getElementById('btn-close-lightbox');
      const lbPrint = document.getElementById('btn-print-pafta');
      const lbBackdrop = document.getElementById('pafta-lightbox');

      if (lbPrev) lbPrev.addEventListener('click', () => stepLightbox(-1));
      if (lbNext) lbNext.addEventListener('click', () => stepLightbox(1));
      if (lbClose) lbClose.addEventListener('click', closeLightbox);
      if (lbPrint) lbPrint.addEventListener('click', printActivePafta);
      if (lbBackdrop) lbBackdrop.addEventListener('click', (e) => { if (e.target === lbBackdrop) closeLightbox(); });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeDemoMenu();
          closeLightbox();
          closeQrModal();
          closeWelcomeOverlay(true);
        } else if (activeLightboxIndex >= 0 && e.key === 'ArrowLeft') {
          stepLightbox(-1);
        } else if (activeLightboxIndex >= 0 && e.key === 'ArrowRight') {
          stepLightbox(1);
        }
      });

      // Harita Katmanları
      document.querySelectorAll('.layer-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.layer;
          engine.state.layers[key] = !engine.state.layers[key];
          renderLayerStates();
          renderMapOverlays();
        });
      });

      // Öneri Filtresi & Butonu
      document.querySelectorAll('input[name="recommend-type"]').forEach((radio) => {
        radio.addEventListener('change', (e) => { engine.state.recommendType = e.target.value; });
      });
      const recommendBtn = document.getElementById('btn-recommend');
      if (recommendBtn) {
        recommendBtn.addEventListener('click', () => {
          const checked = document.querySelector('input[name="recommend-type"]:checked');
          const best = engine.recommendNearestSpot(checked ? checked.value : 'STANDART');
          if (best && engine.state.userCar.mode === 'AT_ENTRY') {
            showSimsekBubble(`${best.id} en iyi seçim! Rezerve et ya da 'Buraya Sür ve Park Et'e bas!`, 4600);
          }
        });
      }

      // Yönetici 3 İç Sekme
      document.querySelectorAll('.subtab-btn').forEach((btn) => {
        btn.addEventListener('click', () => switchAdminSubTab(btn.dataset.adminSubtab));
      });

      // SQL Tablo Seçici & Arama/Filtre
      document.querySelectorAll('.sql-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          engine.state.sqlActiveTable = btn.dataset.sqlTable;
          document.querySelectorAll('.sql-tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
          renderSqlTable();
        });
      });
      const sqlSearch = document.getElementById('sql-search-input');
      if (sqlSearch) {
        sqlSearch.addEventListener('input', () => {
          engine.state.sqlSearch = sqlSearch.value.trim().toLowerCase();
          renderSqlTable();
        });
      }
      const sqlStatus = document.getElementById('sql-status-filter');
      if (sqlStatus) {
        sqlStatus.addEventListener('change', () => {
          engine.state.sqlStatusFilter = sqlStatus.value;
          renderSqlTable();
        });
      }

      // Log Filtreleri + Kopyala / JSON İndir / Temizle
      const logFilters = document.getElementById('log-filters');
      if (logFilters) {
        logFilters.addEventListener('click', (e) => {
          const chip = e.target.closest('.filter-chip');
          if (!chip) return;
          engine.state.logFilter = chip.dataset.logFilter;
          logFilters.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('is-active'));
          chip.classList.add('is-active');
          renderLogs();
        });
      }
      const copyLogsBtn = document.getElementById('btn-copy-logs');
      if (copyLogsBtn) {
        copyLogsBtn.addEventListener('click', () => {
          const lines = getFilteredLogs().map((e) => `[${e.time}] [${e.category}] ${e.message}${e.json ? ' ' + e.json : ''}`).join('\n');
          copyTextToClipboard(lines, 'Loglar Kopyalandı', `${getFilteredLogs().length} satır kopyalandı.`);
        });
      }
      const downloadLogsBtn = document.getElementById('btn-download-logs');
      if (downloadLogsBtn) {
        downloadLogsBtn.addEventListener('click', () => {
          const payload = {
            exported_at: new Date().toISOString(),
            project: Data.PROJECT_META.fullTitle,
            metrics_snapshot: engine.getMetrics(),
            stats: engine.state.stats,
            logs: getFilteredLogs()
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = 'yobu-mmf-otopark-log.json';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast('success', 'JSON Log İndirildi', 'yobu-mmf-otopark-log.json indirildi.');
        });
      }
      const clearLogsBtn = document.getElementById('btn-clear-logs');
      if (clearLogsBtn) clearLogsBtn.addEventListener('click', () => engine.clearLogs());

      // Simülatör & Ölçek Kıyaslama
      document.querySelectorAll('.scale-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          engine.state.scaleMode = btn.dataset.scaleMode;
          renderScaleCompareMode();
        });
      });

      const spotSelect = document.getElementById('sim-spot-select');
      const rangeInput = document.getElementById('sim-distance-range');
      const numberInput = document.getElementById('sim-distance-input');
      if (spotSelect) spotSelect.addEventListener('change', () => renderSimulatorPreview());
      if (rangeInput) {
        rangeInput.addEventListener('input', () => {
          if (numberInput) numberInput.value = rangeInput.value;
          renderSimulatorPreview();
        });
      }
      if (numberInput) {
        numberInput.addEventListener('input', () => {
          const parsed = parseFloat(numberInput.value);
          if (!Number.isNaN(parsed) && rangeInput) rangeInput.value = String(Math.max(-1, Math.min(50, parsed)));
          renderSimulatorPreview();
        });
      }
      document.querySelectorAll('.preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => setSimulatorDistance(parseFloat(btn.dataset.preset)));
      });

      const sendSensorBtn = document.getElementById('btn-send-sensor');
      if (sendSensorBtn) {
        sendSensorBtn.addEventListener('click', () => {
          const spotId = spotSelect ? spotSelect.value : 'P-04';
          const dist = numberInput ? parseFloat(numberInput.value) : 28.5;
          const res = engine.processSensorInput(spotId, dist, { source: 'WOKWI-SIM' });
          const fb = document.getElementById('sim-last-feedback');
          if (fb && res.ok) {
            if (res.action === 'FILTERED') fb.textContent = `${spotId}: Gürültü/Hatalı Ölçüm Filtrelendi (paket yok).`;
            else if (res.action === 'HYSTERESIS') fb.textContent = `${spotId}: Histerezis — "${res.finalStatus}" korundu.`;
            else if (res.violation) fb.textContent = `${spotId}: İhlal yakalandı → ${res.transferredTo || 'Sonlandırıldı'}.`;
            else fb.textContent = `${spotId} → ${res.payload.status} paketi gönderildi.`;
          }
        });
      }

      document.querySelectorAll('.scenario-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const scId = btn.dataset.scenario;
          const sc = Data.TEST_SCENARIOS.find((t) => t.id === scId);
          if (sc && spotSelect) { spotSelect.value = sc.spotId; setSimulatorDistance(sc.distanceCm); }
          engine.runTestScenario(scId);
        });
      });

      const runAllBtn = document.getElementById('btn-run-all-tests');
      if (runAllBtn) {
        runAllBtn.addEventListener('click', () => {
          for (const sc of Data.TEST_SCENARIOS) {
            if (spotSelect) spotSelect.value = sc.spotId;
            setSimulatorDistance(sc.distanceCm);
            engine.runTestScenario(sc.id);
          }
        });
      }

      const copyCppBtn = document.getElementById('btn-copy-cpp');
      if (copyCppBtn) {
        copyCppBtn.addEventListener('click', () => copyTextToClipboard(Data.ESP32_CPP_CODE, 'Kod Kopyalandı', 'ESP32 C++ kodu panoya kopyalandı.'));
      }
    }

    function copyTextToClipboard(text, title, msg) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast('success', title, msg));
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); showToast('success', title, msg); }
      catch (e) { showToast('info', title, 'Metni seçip kopyalayabilirsiniz.'); }
      document.body.removeChild(ta);
    }

    function setSimulatorDistance(val) {
      const rangeInput = document.getElementById('sim-distance-range');
      const numberInput = document.getElementById('sim-distance-input');
      const clamped = Math.max(-1, Math.min(50, Number(val)));
      if (rangeInput) rangeInput.value = clamped.toFixed(1);
      if (numberInput) numberInput.value = clamped.toFixed(1);
      renderSimulatorPreview();
    }

    function switchTab(tabId) {
      engine.state.activeTab = tabId;
      document.querySelectorAll('.tab-btn').forEach((btn) => {
        const active = btn.dataset.tab === tabId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        const active = panel.id === `tab-${tabId}`;
        panel.classList.toggle('is-active', active);
        panel.hidden = !active;
      });
      if (tabId === 'map') {
        requestAnimationFrame(() => {
          renderMapOverlays();
          placeSimsekAtRest();
        });
      }
      if (tabId === 'paftalar') renderPaftalarGallery();
    }

    function switchAdminSubTab(subKey) {
      engine.state.adminSubTab = subKey;
      document.querySelectorAll('.subtab-btn').forEach((btn) => {
        const active = btn.dataset.adminSubtab === subKey;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      ['overview', 'sql', 'logs'].forEach((k) => {
        const el = document.getElementById(`admin-sub-${k}`);
        if (el) {
          el.classList.toggle('is-active', k === subKey);
          el.hidden = k !== subKey;
        }
      });
    }

    function openSpotInSimulator(spotId) {
      const spot = engine.getSpot(spotId);
      const select = document.getElementById('sim-spot-select');
      if (select && spot) { select.value = spot.id; setSimulatorDistance(spot.lastDistanceCm); }
      switchTab('simulator');
    }

    function getFilteredLogs() {
      const f = engine.state.logFilter;
      return f === 'ALL' ? engine.state.logs : engine.state.logs.filter((e) => e.category === f);
    }

    /* ----------------------------------------------------------------------
       QR MODAL YÖNETİMİ
       ---------------------------------------------------------------------- */
    function getDefaultShareUrl() {
      if (typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.href)) {
        return window.location.href;
      }
      return 'https://yobu-mmf.github.io/akilliotopark/';
    }

    function openQrModal() {
      const modal = document.getElementById('qr-modal');
      const input = document.getElementById('qr-url-input');
      if (!modal) return;
      if (input && !input.value.trim()) {
        input.value = getDefaultShareUrl();
      }
      renderQrCode(input ? input.value : getDefaultShareUrl());
      modal.hidden = false;
    }

    function closeQrModal() {
      const modal = document.getElementById('qr-modal');
      if (modal) modal.hidden = true;
    }

    function renderQrCode(urlText) {
      const stage = document.getElementById('qr-svg-preview');
      const metaEl = document.getElementById('qr-meta-info');
      if (!stage) return;
      const clean = String(urlText || '').trim() || getDefaultShareUrl();
      const qr = Data.QREncoder.generateMatrix(clean);
      stage.innerHTML = Data.QREncoder.toSvg(clean, 224);
      if (metaEl) {
        metaEl.textContent = `ISO/IEC 18004 · Sürüm ${qr.version} (${qr.size}×${qr.size} modül) · ECC-L · Harici kütüphanesiz`;
      }
    }

    /* ----------------------------------------------------------------------
       PAFTALAR GALERİSİ, LIGHTBOX VE YAZDIRMA / PDF
       ---------------------------------------------------------------------- */
    function getPaftaContext() {
      return {
        spots: engine.state.spots,
        metrics: engine.getMetrics(),
        testResults: engine.state.testResults
      };
    }

    function renderPaftalarGallery() {
      const grid = document.getElementById('paftalar-grid');
      if (!grid) return;
      const ctx = getPaftaContext();

      grid.innerHTML = Data.PAFTA_CATALOG.map((p, idx) => `
        <button type="button" class="pafta-card" data-pafta-idx="${idx}" aria-label="${escapeHtml(p.code + ': ' + p.title)}">
          <div class="pafta-thumb">${Data.renderPaftaSvg(p.id, ctx)}</div>
          <div class="pafta-card__body">
            <div class="pafta-card__meta">
              <span class="pafta-code-tag">${escapeHtml(p.code)}</span>
              <span class="pafta-disc">${escapeHtml(p.discipline)}</span>
            </div>
            <h3>${escapeHtml(p.title)}</h3>
            <p>${escapeHtml(p.summary)}</p>
          </div>
        </button>
      `).join('');

      grid.querySelectorAll('.pafta-card').forEach((card) => {
        card.addEventListener('click', () => openLightbox(Number(card.dataset.paftaIdx)));
      });
    }

    function openLightbox(index) {
      const total = Data.PAFTA_CATALOG.length;
      activeLightboxIndex = ((index % total) + total) % total;
      const meta = Data.PAFTA_CATALOG[activeLightboxIndex];
      const modal = document.getElementById('pafta-lightbox');
      const codeEl = document.getElementById('lightbox-code');
      const titleEl = document.getElementById('lightbox-title');
      const stage = document.getElementById('lightbox-stage');
      if (!modal || !stage) return;

      if (codeEl) codeEl.textContent = `${meta.code} (${activeLightboxIndex + 1}/${total})`;
      if (titleEl) titleEl.textContent = meta.title;
      stage.innerHTML = Data.renderPaftaSvg(meta.id, getPaftaContext());
      modal.hidden = false;
    }

    function stepLightbox(delta) {
      if (activeLightboxIndex < 0) return;
      openLightbox(activeLightboxIndex + delta);
    }

    function closeLightbox() {
      const modal = document.getElementById('pafta-lightbox');
      if (modal) modal.hidden = true;
      activeLightboxIndex = -1;
    }

    function printActivePafta() {
      if (activeLightboxIndex < 0) return;
      const meta = Data.PAFTA_CATALOG[activeLightboxIndex];
      const sheet = document.getElementById('print-pafta-sheet');
      if (!sheet) return;
      sheet.innerHTML = Data.renderPaftaSvg(meta.id, getPaftaContext());
      window.print();
    }

    /* ----------------------------------------------------------------------
       TAM RENDER DÖNGÜSÜ
       ---------------------------------------------------------------------- */
    function renderAll() {
      const metrics = engine.getMetrics();
      renderLedSignboard(metrics);
      renderLayerStates();
      renderParkingMap(metrics);
      renderAlgorithmDecisionCard();
      renderActiveReservationPanel();
      renderSpotInspector();
      renderAdminPanel(metrics);
      renderSustainabilityCard();
      renderHourlyChart(metrics);
      renderPowerHealthCard();
      renderSqlTable();
      renderLogs();
      populateSimulatorSpotSelect();
      renderSimulatorPreview();
      renderScaleCompareMode();
      renderTestMatrix();
      if (engine.state.activeTab === 'paftalar') renderPaftalarGallery();
      if (activeLightboxIndex >= 0) openLightbox(activeLightboxIndex);
      requestAnimationFrame(() => {
        renderMapOverlays();
        placeSimsekAtRest();
      });
    }

    function renderLedSignboard(metrics) {
      document.getElementById('sign-total').textContent = String(metrics.total);
      document.getElementById('sign-free').textContent = String(metrics.free);
      document.getElementById('sign-occupied').textContent = String(metrics.occupied);
      document.getElementById('sign-disabled-free').textContent = String(metrics.disabledFree);
      const disPill = document.getElementById('sign-disabled-pill');
      if (disPill) disPill.classList.toggle('is-blue-glow', metrics.disabledFree > 0);
      document.getElementById('sign-top-free').textContent = String(metrics.topRowFree);
      document.getElementById('sign-bottom-free').textContent = String(metrics.bottomRowFree);

      const totemEl = document.getElementById('mini-totem-free');
      if (totemEl) totemEl.textContent = String(metrics.free);

      const rzvWrap = document.getElementById('sign-reserved-wrap');
      const rzvVal = document.getElementById('sign-reserved');
      if (rzvWrap && rzvVal) {
        rzvVal.textContent = String(metrics.reserved);
        rzvWrap.hidden = metrics.reserved === 0;
      }
    }

    function renderLayerStates() {
      const plan = document.getElementById('parking-site-plan');
      if (plan) {
        plan.classList.toggle('layer-hardware-on', engine.state.layers.hardware);
        plan.classList.toggle('layer-accessibility-on', engine.state.layers.accessibility);
        plan.classList.toggle('layer-distance-on', engine.state.layers.distance);
      }
      document.querySelectorAll('.layer-toggle-btn').forEach((btn) => {
        const active = Boolean(engine.state.layers[btn.dataset.layer]);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    function renderParkingMap(metrics) {
      const nodeMap = [
        { id: 'NODE-1', container: 'map-node-1-spots', countEl: 'map-node-1-count', isBottom: false },
        { id: 'NODE-2', container: 'map-node-2-spots', countEl: 'map-node-2-count', isBottom: false },
        { id: 'NODE-3', container: 'map-node-3-spots', countEl: 'map-node-3-count', isBottom: true },
        { id: 'NODE-4', container: 'map-node-4-spots', countEl: 'map-node-4-count', isBottom: true }
      ];

      for (const cfg of nodeMap) {
        const ns = metrics.byNode[cfg.id];
        const countEl = document.getElementById(cfg.countEl);
        if (countEl && ns) {
          const rzvPart = ns.reserved > 0 ? ` · ${ns.reserved} Rzv` : '';
          countEl.textContent = `${ns.free} Boş · ${ns.occupied} Dolu${rzvPart}`;
        }

        const grid = document.getElementById(cfg.container);
        if (!grid) continue;

        grid.innerHTML = engine.state.spots
          .filter((s) => s.nodeId === cfg.id)
          .map((spot) => {
            const stateClass =
              spot.status === 'BOS' ? 'spot-bay--free' : spot.status === 'DOLU' ? 'spot-bay--occupied' : 'spot-bay--reserved';
            const ledClass =
              spot.status === 'BOS' ? 'spot-led-dot--free' : spot.status === 'DOLU' ? 'spot-led-dot--occupied' : 'spot-led-dot--reserved';
            const statusText = spot.status === 'BOS' ? 'BOŞ' : spot.status === 'DOLU' ? 'DOLU' : 'REZERVE';

            const isDisabled = spot.type === 'ENGELLI';
            const isUserParked = engine.state.userCar.mode === 'PARKED' && engine.state.userCar.parkedSpotId === spot.id;
            const isSelected = engine.state.selectedSpotId === spot.id;
            const isRecommended = engine.state.recommendedSpotId === spot.id || engine.state.activeRouteSpotId === spot.id;
            const isNoiseFlash = engine.state.noiseFlashSpotId === spot.id;

            const midHtml = isUserParked
              ? simsekTopSvg(cfg.isBottom ? 'down' : 'up')
              : spot.status === 'DOLU'
              ? carTopSvg(isDisabled ? '#1D4ED8' : '#334155', cfg.isBottom)
              : spot.status === 'REZERVE'
              ? reservedRingSvg()
              : freeLedRingSvg(isDisabled);

            const bottomStatusLabel = isUserParked
              ? 'SENİN ARACIN'
              : isDisabled && spot.status === 'BOS'
              ? 'ENG. BOŞ'
              : statusText;

            const classes = [
              'spot-bay',
              stateClass,
              isDisabled ? 'spot-bay--disabled' : '',
              isUserParked ? 'spot-bay--user-car' : '',
              isSelected ? 'is-selected' : '',
              isRecommended ? 'is-recommended' : '',
              isNoiseFlash ? 'is-noise-flash' : ''
            ]
              .filter(Boolean)
              .join(' ');

            return `
              <button
                type="button"
                class="${classes}"
                data-spot-id="${spot.id}"
                aria-label="${spot.id} ${isDisabled ? 'Engelli' : 'Standart'} Park Cebi, Durum ${bottomStatusLabel}"
                title="${spot.id} · ${isUserParked ? 'SENİN ARACIN (Şimşek)' : isDisabled ? 'Engelli (3.50×5.00 m)' : 'Standart (2.50×5.00 m)'} · ${spot.nodeId} · Maliyet: ${computeSpotCost(spot)}"
              >
                <span class="spot-bay__top">
                  <span class="spot-bay__code">${spot.id}</span>
                  ${isUserParked ? '<span class="spot-user-pill">SEN</span>' : isDisabled ? `<span class="spot-disabled-icon" aria-hidden="true">${wheelchairMiniSvg()}</span>` : ''}
                </span>
                <span class="spot-bay__mid">
                  ${midHtml}
                  <span class="spot-dist-pill">${Math.round(spot.distanceToEntranceM)} m</span>
                </span>
                <span class="spot-bay__bottom">
                  <span class="spot-led-dot ${ledClass}"></span>
                  <span>${bottomStatusLabel}</span>
                </span>
              </button>
            `;
          })
          .join('');

        grid.querySelectorAll('.spot-bay').forEach((btn) => {
          btn.addEventListener('click', () => {
            engine.state.selectedSpotId = btn.dataset.spotId;
            renderAll();
          });
        });
      }
    }

    function renderAlgorithmDecisionCard() {
      const card = document.getElementById('algorithm-decision-card');
      if (!card) return;

      const dec = engine.state.decisionCard;
      if (!dec || !dec.open || dec.rows.length === 0) {
        card.hidden = true;
        return;
      }

      card.hidden = false;
      const rowsHtml = dec.rows
        .map((r) => {
          const isWin = r.selected;
          const typeBadge =
            r.spotType === 'ENGELLI'
              ? '<span class="status-badge status-badge--disabled">Engelli Uygun (3.5×5 m)</span>'
              : '<span class="status-badge status-badge--pending">Standart (2.5×5 m)</span>';
          const decisionBadge = isWin
            ? '<span class="status-badge status-badge--pass">SEÇİLDİ</span>'
            : '<span class="subtle-badge">Alternatif</span>';

          return `
            <tr class="${isWin ? 'is-winner' : ''}">
              <td><strong>${r.spotId}</strong> <small style="color:#F5C7CE">(${r.nodeId})</small></td>
              <td>${r.driveDistanceM.toFixed(1)} m <small style="color:#F5C7CE">(~${r.driveTimeSec} sn)</small></td>
              <td>${r.walkDistanceM.toFixed(1)} m <small style="color:#F5C7CE">(~${r.walkTimeSec} sn)</small></td>
              <td>${typeBadge}</td>
              <td><strong style="font-family:var(--font-mono)">${r.costScore.toFixed(2)}</strong></td>
              <td>${decisionBadge}</td>
            </tr>
          `;
        })
        .join('');

      card.innerHTML = `
        <div class="decision-head">
          <div>
            <h3 class="card-title">Algoritma Karar Özeti (En İyi İlk 3 Aday)</h3>
            <p class="card-subtitle">Sürüş ve fakülte ana girişine yürüme mesafelerini dengeleyen şeffaf maliyet puanlaması</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="formula-pill">Maliyet = Sürüş_m × 0.4 + Yürüme_m × 0.6</span>
            <button type="button" class="btn btn--outline btn--sm" id="btn-close-decision">Kapat &times;</button>
          </div>
        </div>
        <div class="table-responsive">
          <table class="data-table decision-table">
            <thead>
              <tr>
                <th>Cep Kodu</th>
                <th>Sürüş Mesafesi</th>
                <th>Yürüme Mesafesi</th>
                <th>Engelli Uygunluğu</th>
                <th>Maliyet Puanı</th>
                <th>Karar</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;

      const closeBtn = document.getElementById('btn-close-decision');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          engine.state.decisionCard.open = false;
          engine.state.activeRouteSpotId = null;
          engine.state.recommendedSpotId = null;
          renderAll();
        });
      }
    }

    function renderMapOverlays() {
      const plan = document.getElementById('parking-site-plan');
      const routeSvg = document.getElementById('map-route-svg');
      const layersSvg = document.getElementById('map-layers-svg');
      if (!plan || !routeSvg || !layersSvg) return;

      const planRect = plan.getBoundingClientRect();
      if (planRect.width < 10 || planRect.height < 10) return;

      const rel = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left - planRect.left,
          right: r.right - planRect.left,
          top: r.top - planRect.top,
          bottom: r.bottom - planRect.top,
          cx: r.left - planRect.left + r.width / 2,
          cy: r.top - planRect.top + r.height / 2
        };
      };

      const W = planRect.width;
      const H = planRect.height;
      routeSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      layersSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);

      const targetId = engine.state.activeRouteSpotId;
      if (!targetId) {
        routeSvg.innerHTML = '';
      } else {
        const spot = engine.getSpot(targetId);
        const sR = rel(plan.querySelector(`.spot-bay[data-spot-id="${targetId}"]`));
        const eR = rel(document.getElementById('map-entry-portal'));
        const bayR = rel(document.getElementById('entry-asphalt-bay'));
        const cR = rel(document.getElementById('map-corridor'));
        const wR = rel(document.getElementById('map-walkway'));
        const mR = rel(document.getElementById('map-main-entrance'));
        const aR = rel(document.getElementById('center-ped-aisle'));

        if (spot && sR && eR && cR && wR && mR) {
          const startX = eR.right - 14;
          const laneY = bayR ? bayR.cy + 2 : cR.cy;
          const isTop = spot.row === 'UST';
          const turnR = Math.min(18, Math.max(8, (sR.cx - startX) * 0.25));
          const turnStartX = Math.max(startX + 6, sR.cx - turnR);
          const turnCornerY = isTop ? laneY - turnR : laneY + turnR;
          const bayStopY = sR.cy + (isTop ? 4 : -4);

          const driveD = `M ${startX} ${laneY} L ${turnStartX} ${laneY} Q ${sR.cx} ${laneY} ${sR.cx} ${turnCornerY} L ${sR.cx} ${bayStopY}`;

          const walkY = wR.cy;
          const entranceX = mR.cx;
          const entranceY = mR.bottom + 1;
          const walkD = isTop
            ? `M ${sR.cx} ${sR.top + 3} L ${sR.cx} ${walkY} L ${entranceX} ${walkY} L ${entranceX} ${entranceY}`
            : `M ${sR.cx} ${sR.top + 2} L ${sR.cx} ${cR.bottom + 2} L ${aR ? aR.cx : entranceX} ${cR.bottom + 2} L ${aR ? aR.cx : entranceX} ${walkY} L ${entranceX} ${walkY} L ${entranceX} ${entranceY}`;

          routeSvg.innerHTML = `
            <defs>
              <marker id="arrow-drive" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#0284C7" />
              </marker>
              <marker id="arrow-walk" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#059669" />
              </marker>
            </defs>
            <path d="${driveD}" class="route-drive-glow" />
            <path d="${driveD}" class="route-drive-path" marker-end="url(#arrow-drive)" />
            <circle cx="${startX}" cy="${laneY}" r="4.5" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.8" />
            <path d="${walkD}" class="route-walk-glow" />
            <path d="${walkD}" class="route-walk-path" marker-end="url(#arrow-walk)" />
          `;
        }
      }

      let layerMarkup = '';
      if (engine.state.layers.hardware) {
        const parts = [];
        for (const nId of ['NODE-1', 'NODE-2', 'NODE-3', 'NODE-4']) {
          const cEl = document.getElementById(`cluster-${nId}`);
          const cRect = rel(cEl);
          if (!cRect) continue;
          const isBottom = nId === 'NODE-3' || nId === 'NODE-4';
          const busY = isBottom ? cRect.bottom - 16 : cRect.top + 16;
          const powerY = isBottom ? cRect.bottom - 12 : cRect.top + 12;
          parts.push(
            `<line x1="${cRect.left + 8}" y1="${powerY}" x2="${cRect.right - 8}" y2="${powerY}" class="hw-power-bus" />`,
            `<line x1="${cRect.left + 8}" y1="${busY}" x2="${cRect.right - 8}" y2="${busY}" class="hw-signal-bus" />`
          );
          cEl.querySelectorAll('.spot-bay').forEach((bay) => {
            const bR = rel(bay);
            if (!bR) return;
            parts.push(`<line x1="${bR.cx}" y1="${busY}" x2="${bR.cx}" y2="${isBottom ? bR.bottom - 3 : bR.top + 3}" stroke="#2563EB" stroke-width="1.2" opacity="0.65" />`);
          });
        }
        layerMarkup += parts.join('');
      }

      if (engine.state.layers.accessibility) {
        const p1 = rel(plan.querySelector('.spot-bay[data-spot-id="P-01"]'));
        const p2 = rel(plan.querySelector('.spot-bay[data-spot-id="P-02"]'));
        const walkway = rel(document.getElementById('map-walkway'));
        const entrance = rel(document.getElementById('map-main-entrance'));
        if (p1 && p2 && walkway && entrance) {
          const rx = (p1.cx + p2.cx) / 2;
          layerMarkup += `
            <path d="M ${rx} ${p1.top + 2} L ${rx} ${walkway.cy} L ${entrance.cx} ${walkway.cy} L ${entrance.cx} ${entrance.bottom + 2}"
              fill="none" stroke="#2563EB" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round" />
          `;
        }
      }

      layersSvg.innerHTML = layerMarkup;
    }

    /* ----------------------------------------------------------------------
       TEKLEŞTİRİLMİŞ SAĞ KONTROL KARTI
       ---------------------------------------------------------------------- */
    function renderActiveReservationPanel() {
      const panel = document.getElementById('active-reservation-panel');
      if (!panel) return;

      const list = engine.state.reservations;
      const userCar = engine.state.userCar;

      let parkedHtml = '';
      if (userCar.mode === 'PARKED' && userCar.parkedSpotId) {
        parkedHtml = `
          <div class="user-parked-box">
            <div class="user-parked-head">
              <span class="user-parked-pill">ŞİMŞEK · ${escapeHtml(userCar.parkedSpotId)}</span>
              <span class="status-badge status-badge--occupied">SENİN ARACIN</span>
            </div>
            <p class="user-parked-note">Aracınız güvenle park hâlinde (6.2 cm DOLU). Ayrılmaya hazır olduğunuzda çıkış yapabilirsiniz.</p>
            <button type="button" class="btn btn--danger btn--cta btn--full" id="btn-user-exit">Otoparktan Çıkış Yap</button>
          </div>
        `;
      }

      if (list.length === 0) {
        if (parkedHtml) {
          panel.innerHTML = `<h3 class="rail-title">Aracım (Şimşek)</h3>${parkedHtml}`;
          const exitBtn = document.getElementById('btn-user-exit');
          if (exitBtn) exitBtn.addEventListener('click', driveOutOfParking);
          return;
        }
        panel.innerHTML = `
          <h3 class="rail-title">Aktif Rezervasyon</h3>
          <div class="empty-state">
            Şimşek girişte hazır bekliyor! Haritadan <strong>yeşil (BOŞ)</strong> bir cep seçin veya <strong>En Yakın Boş Cebi Öner</strong> tuşuna basın.
          </div>
        `;
        return;
      }

      const rzv = list[0];
      const urgent = rzv.remainingSeconds <= 15;
      const transferHtml = rzv.transferredFrom
        ? `<div class="transfer-chip">İhlal Aktarımı: ${escapeHtml(rzv.transferredFrom)} → ${escapeHtml(rzv.spotId)}</div>`
        : '';

      panel.innerHTML = `
        <h3 class="rail-title">Aktif Rezervasyon ${list.length > 1 ? `(${list.length})` : ''}</h3>
        ${parkedHtml}
        <div class="reservation-box">
          <div class="reservation-top">
            <span class="reservation-spot-pill">${escapeHtml(rzv.spotId)} · ${escapeHtml(rzv.id)}</span>
            <span class="countdown-clock${urgent ? ' countdown-clock--urgent' : ''}" data-rzv-clock="${rzv.id}">${formatCountdown(rzv.remainingSeconds)}</span>
          </div>
          ${transferHtml}
          <div class="reservation-actions">
            <button type="button" class="btn btn--success btn--cta btn--full" data-rzv-action="confirm" data-rzv-id="${rzv.id}">Sür ve Park Et (Onayla)</button>
            <button type="button" class="btn btn--warning btn--sm" data-rzv-action="speedup" data-rzv-id="${rzv.id}">5 sn Hızlandır</button>
            <button type="button" class="btn btn--outline btn--sm" data-rzv-action="cancel" data-rzv-id="${rzv.id}">İptal</button>
          </div>
        </div>
      `;

      const exitBtn = document.getElementById('btn-user-exit');
      if (exitBtn) exitBtn.addEventListener('click', driveOutOfParking);

      panel.querySelectorAll('[data-rzv-action]').forEach((btn) => {
        btn.addEventListener('click', () => handleReservationAction(btn.dataset.rzvAction, btn.dataset.rzvId));
      });
    }

    function handleReservationAction(action, reservationId) {
      const rzv = engine.state.reservations.find((r) => r.id === reservationId);
      if (!rzv) return;
      if (action === 'confirm') {
        if (engine.state.userCar.mode === 'AT_ENTRY') {
          driveAndParkAt(rzv.spotId, rzv.id);
        } else {
          engine.confirmReservationArrival(reservationId);
        }
      } else if (action === 'speedup') {
        engine.speedUpReservation(reservationId, 5);
      } else if (action === 'cancel') {
        engine.cancelReservation(reservationId, false);
      }
    }

    function renderSpotInspector() {
      const panel = document.getElementById('spot-inspector-panel');
      if (!panel) return;

      const spot = engine.getSpot(engine.state.selectedSpotId);
      if (!spot) return;

      const isUserParkedHere = engine.state.userCar.mode === 'PARKED' && engine.state.userCar.parkedSpotId === spot.id;
      const badgeCls =
        spot.status === 'BOS' ? 'status-badge--free' : spot.status === 'DOLU' ? 'status-badge--occupied' : 'status-badge--reserved';
      const statusText = isUserParkedHere ? 'SENİN ARACIN' : spot.status === 'BOS' ? 'BOŞ' : spot.status;
      const activeRzv = engine.state.reservations.find((r) => r.spotId === spot.id);

      let actionButtonsHtml = '';
      if (isUserParkedHere) {
        actionButtonsHtml = `
          <button type="button" class="btn btn--danger btn--cta btn--full" id="insp-user-exit">Otoparktan Çıkış Yap</button>
          <button type="button" class="btn btn--outline btn--full" id="insp-open-sim">Simülatörde Test Et</button>
        `;
      } else if (spot.status === 'BOS') {
        actionButtonsHtml = `
          <button type="button" class="btn btn--primary btn--cta btn--full" id="insp-primary-action">15 dk Rezerve Et</button>
          ${engine.state.userCar.mode === 'AT_ENTRY' ? '<button type="button" class="btn btn--success btn--cta btn--full" id="insp-direct-drive">Buraya Sür ve Park Et</button>' : ''}
          <button type="button" class="btn btn--outline btn--full" id="insp-open-sim">Simülatörde Test Et</button>
        `;
      } else if (spot.status === 'REZERVE' && activeRzv) {
        actionButtonsHtml = `
          <button type="button" class="btn btn--success btn--cta btn--full" id="insp-primary-action">Sür ve Park Et (Onayla)</button>
          <button type="button" class="btn btn--outline btn--full" id="insp-open-sim">Simülatörde Test Et</button>
        `;
      } else {
        actionButtonsHtml = `
          <button type="button" class="btn btn--success btn--full" id="insp-primary-action">Araç Çıkışı Simüle Et (BOŞ)</button>
          <button type="button" class="btn btn--outline btn--full" id="insp-open-sim">Simülatörde Test Et</button>
        `;
      }

      panel.innerHTML = `
        <h3 class="rail-title">Seçili Park Cebi Özeti</h3>
        <div class="inspector-head">
          <div>
            <div class="inspector-code">${spot.id}</div>
            <div class="inspector-sub">${spot.type === 'ENGELLI' ? 'Engelli' : 'Standart'} · ${spot.widthM.toFixed(2)}×${spot.lengthM.toFixed(2)} m · ${spot.nodeId}</div>
          </div>
          <span class="status-badge ${badgeCls}">${statusText}</span>
        </div>
        <div class="inspector-specs">
          <div class="spec-cell"><span>HC-SR04 Ölçüm</span><strong>${spot.lastDistanceCm.toFixed(1)} cm</strong></div>
          <div class="spec-cell"><span>Maliyet Puanı</span><strong>${computeSpotCost(spot).toFixed(2)}</strong></div>
          <div class="spec-cell"><span>Girişten Sürüş</span><strong>${spot.driveDistanceM} m (~${spot.driveTimeSec} sn)</strong></div>
          <div class="spec-cell"><span>Ana Girişe Yürüme</span><strong>${spot.distanceToEntranceM} m (~${spot.walkTimeSec} sn)</strong></div>
        </div>
        <div class="inspector-two-btns">
          ${actionButtonsHtml}
        </div>
      `;

      const exitBtn = document.getElementById('insp-user-exit');
      if (exitBtn) exitBtn.addEventListener('click', driveOutOfParking);

      const directBtn = document.getElementById('insp-direct-drive');
      if (directBtn) directBtn.addEventListener('click', () => driveAndParkAt(spot.id, null));

      const primaryBtn = document.getElementById('insp-primary-action');
      if (primaryBtn) {
        primaryBtn.addEventListener('click', () => {
          if (spot.status === 'BOS') {
            const res = engine.reserveSpot(spot.id);
            if (res.ok && engine.state.userCar.mode === 'AT_ENTRY') {
              showSimsekBubble(`${spot.id} ayrıldı! 'Sür ve Park Et'e bas, gidelim!`, 4800);
            }
          } else if (spot.status === 'REZERVE' && activeRzv) {
            if (engine.state.userCar.mode === 'AT_ENTRY') driveAndParkAt(spot.id, activeRzv.id);
            else engine.confirmReservationArrival(activeRzv.id);
          } else {
            engine.processSensorInput(spot.id, 32.0, { source: 'HARITA-SIM' });
          }
        });
      }
      const simBtn = document.getElementById('insp-open-sim');
      if (simBtn) simBtn.addEventListener('click', () => openSpotInSimulator(spot.id));
    }

    /* ----------------------------------------------------------------------
       YÖNETİCİ PANELİ: GENEL BAKIŞ, SÜRDÜRÜLEBİLİRLİK, CANLI SQL & LOGLAR
       ---------------------------------------------------------------------- */
    function renderAdminPanel(metrics) {
      document.getElementById('kpi-total').textContent = String(metrics.total);
      document.getElementById('kpi-occupied').textContent = String(metrics.occupied);
      document.getElementById('kpi-occupied-meta').textContent = `Doluluk Oranı: %${metrics.occupancyFormatted}`;
      document.getElementById('kpi-free').textContent = String(metrics.free);
      document.getElementById('kpi-free-meta').textContent = `Üst: ${metrics.topRowFree} • Alt: ${metrics.bottomRowFree}`;
      document.getElementById('kpi-disabled-free').textContent = String(metrics.disabledFree);
      document.getElementById('kpi-disabled-meta').textContent = `${metrics.disabledTotal} engelli cebinden ${metrics.disabledFree}’i boş`;
      document.getElementById('kpi-reserved').textContent = String(metrics.reserved);

      const c = 2 * Math.PI * 70;
      const occLen = (metrics.occupancyPercent / 100) * c;
      const rzvLen = (metrics.reservedPercent / 100) * c;
      const occRing = document.getElementById('donut-occupied-ring');
      const rzvRing = document.getElementById('donut-reserved-ring');
      if (occRing) { occRing.style.strokeDasharray = `${occLen} ${c}`; occRing.style.strokeDashoffset = '0'; }
      if (rzvRing) { rzvRing.style.strokeDasharray = `${occLen + rzvLen} ${c}`; rzvRing.style.strokeDashoffset = '0'; }

      document.getElementById('donut-percent').textContent = `%${metrics.occupancyFormatted}`;
      document.getElementById('gauge-occupied-count').textContent = `${metrics.occupied} / ${metrics.total}`;
      document.getElementById('gauge-free-count').textContent = `${metrics.free} / ${metrics.total}`;
      document.getElementById('gauge-reserved-count').textContent = `${metrics.reserved} / ${metrics.total}`;
      document.getElementById('gauge-top-summary').textContent = `${metrics.topRowFree} Boş · ${metrics.topRowOccupied} Dolu`;
      document.getElementById('gauge-bottom-summary').textContent = `${metrics.bottomRowFree} Boş · ${metrics.bottomRowOccupied} Dolu`;

      const nodesGrid = document.getElementById('admin-nodes-grid');
      if (nodesGrid) {
        nodesGrid.innerHTML = Data.ESP32_NODES.map((node) => {
          const stats = metrics.byNode[node.id];
          const dots = engine.state.spots
            .filter((s) => s.nodeId === node.id)
            .map((s) => {
              const cls = s.status === 'BOS' ? 'mini-spot-btn--free' : s.status === 'DOLU' ? 'mini-spot-btn--occupied' : 'mini-spot-btn--reserved';
              return `<button type="button" class="mini-spot-btn ${cls}" data-jump-spot="${s.id}" title="${s.id}: ${s.status}">${s.id.replace('P-', '')}</button>`;
            })
            .join('');
          return `
            <div class="node-health-card">
              <div class="node-health-top">
                <span class="node-health-title">${node.id} (${node.rangeLabel})</span>
                <span class="wifi-badge">Wi-Fi Bağlı</span>
              </div>
              <div class="node-health-specs">
                <span>Boş: <strong>${stats.free}</strong></span>
                <span>Dolu: <strong>${stats.occupied}</strong></span>
                <span>~${node.nominalCurrentMa} mA · 5V/2A</span>
              </div>
              <div class="node-mini-dots">${dots}</div>
            </div>
          `;
        }).join('');

        nodesGrid.querySelectorAll('[data-jump-spot]').forEach((btn) => {
          btn.addEventListener('click', () => {
            engine.state.selectedSpotId = btn.dataset.jumpSpot;
            switchTab('map');
            renderAll();
          });
        });
      }
    }

    function renderSustainabilityCard() {
      const card = document.getElementById('sustainability-card');
      if (!card) return;
      const vehicles = engine.state.stats.guidedVehicles;
      const savedMinutes = (vehicles * Data.PROJECT_META.savedMinPerGuidance).toFixed(1);
      const savedCo2Grams = vehicles * Data.PROJECT_META.savedCo2GramsPerGuidance;

      card.innerHTML = `
        <div class="card-header">
          <div>
            <h2 class="card-title">Sürdürülebilirlik &amp; Kentsel Kazanım Özeti</h2>
            <p class="card-subtitle">Dinamik yönlendirme ile kampüs içi park arama süresinde ve egzoz emisyonunda canlı kazanım</p>
          </div>
          <span class="status-badge status-badge--pass">Canlı Artan Sayaç</span>
        </div>
        <div class="sustain-grid">
          <div class="sustain-metric">
            <span>Yönlendirilen Araç</span>
            <strong>${vehicles}</strong>
            <small>Dinamik rehberlik alan toplam araç</small>
          </div>
          <div class="sustain-metric">
            <span>Kazanılan Arama Süresi</span>
            <strong>${savedMinutes} dk</strong>
            <small>Kampüs içi dolaşım süresi tasarrufu</small>
          </div>
          <div class="sustain-metric">
            <span>Önlenen Tahmini CO₂</span>
            <strong>${savedCo2Grams.toLocaleString('tr-TR')} g</strong>
            <small>≈ ${(savedCo2Grams / 1000).toFixed(2)} kg azaltılmış emisyon</small>
          </div>
        </div>
        <div class="sustain-note">
          <strong>Şeffaf Hesaplama Varsayımı:</strong> Her dinamik park yönlendirmesinin ortalama <strong>2.5 dk</strong> arama süresini ve <strong>45 g CO₂</strong> emisyonunu önlediği kabul edilir (başlangıçta dolu 21 araç + canlı oturum yönlendirmeleri).
        </div>
      `;
    }

    function renderHourlyChart(metrics) {
      const container = document.getElementById('hourly-chart-container');
      if (!container) return;
      const svgW = 580;
      const svgH = 215;
      const padL = 36;
      const padR = 12;
      const padT = 24;
      const padB = 30;
      const plotW = svgW - padL - padR;
      const plotH = svgH - padT - padB;
      const slotW = plotW / Data.HOURLY_OCCUPANCY_PROFILE.length;
      const barW = Math.min(30, slotW * 0.6);

      const grid = [0, 25, 50, 75, 100]
        .map((pct) => {
          const y = padT + plotH - (pct / 100) * plotH;
          return `<line x1="${padL}" y1="${y}" x2="${svgW - padR}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="${pct === 0 ? '' : '3 3'}" />
                  <text x="${padL - 5}" y="${y + 3}" text-anchor="end" fill="#64748B" font-size="9.5">%${pct}</text>`;
        })
        .join('');

      const bars = Data.HOURLY_OCCUPANCY_PROFILE.map((slot, idx) => {
        const val = slot.isLive ? Number(metrics.occupancyPercent.toFixed(1)) : slot.percent;
        const barH = Math.max(4, (val / 100) * plotH);
        const x = padL + idx * slotW + (slotW - barW) / 2;
        const y = padT + plotH - barH;
        const cx = x + barW / 2;
        const fill = slot.isLive ? '#0284C7' : slot.isPeak ? '#DC2626' : '#1B3E68';
        const tag = slot.isLive
          ? `<text x="${cx}" y="${Math.max(10, y - 12)}" text-anchor="middle" fill="#0284C7" font-size="8" font-weight="800">CANLI</text>`
          : slot.isPeak
          ? `<text x="${cx}" y="${Math.max(10, y - 12)}" text-anchor="middle" fill="#DC2626" font-size="8" font-weight="800">PİK</text>`
          : '';
        return `
          <g>
            <title>${slot.hour}: %${val.toFixed(1)} (${slot.note})</title>
            ${tag}
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${fill}" />
            <text x="${cx}" y="${y - 3}" text-anchor="middle" fill="#334155" font-size="8.5" font-weight="800">%${val.toFixed(0)}</text>
            <text x="${cx}" y="${svgH - 11}" text-anchor="middle" fill="${slot.isLive ? '#0284C7' : '#475569'}" font-size="9.5" font-weight="${slot.isLive || slot.isPeak ? '800' : '600'}">${slot.hour}</text>
          </g>
        `;
      }).join('');

      container.innerHTML = `<svg viewBox="0 0 ${svgW} ${svgH}" class="hourly-chart-svg">${grid}${bars}</svg>`;
    }

    function renderPowerHealthCard() {
      const card = document.getElementById('power-health-card');
      if (!card) return;
      const p = Data.HARDWARE_POWER_SPECS;
      const st = engine.state.stats;
      const utilPct = ((p.nodeNominalAvgMa / p.supplyCurrentMa) * 100).toFixed(1);
      const marginPct = (100 - Number(utilPct)).toFixed(1);

      card.innerHTML = `
        <div class="card-header">
          <div>
            <h2 class="card-title">Donanım Güç Bütçesi &amp; Ağ Sağlığı</h2>
            <p class="card-subtitle">5V/2A regüle besleme marjı ve canlı telemetri sayaçları</p>
          </div>
        </div>
        <div class="power-metrics-grid">
          <div class="power-metric-box"><span>Düğüm Başı Yük</span><strong>~${p.nodeNominalRangeMa}</strong></div>
          <div class="power-metric-box"><span>Besleme Kaynağı</span><strong>5V / 2A (2000 mA)</strong></div>
          <div class="power-metric-box"><span>Wi-Fi Gecikmesi</span><strong>${st.wifiLatencyMs} ms</strong></div>
          <div class="power-metric-box"><span>Güvenlik Marjı</span><strong>%${marginPct} Rezerv</strong></div>
        </div>
        <div class="power-margin-bar-wrap">
          <div class="power-margin-head"><span>Nominal Kullanım (~${p.nodeNominalAvgMa} / ${p.supplyCurrentMa} mA)</span><span>%${utilPct}</span></div>
          <div class="power-bar-track"><div class="power-bar-fill" style="width:${utilPct}%"></div></div>
        </div>
        <div class="health-counters-row">
          <div class="health-counter"><strong>${st.packetsProcessed}</strong><span>HTTP POST</span></div>
          <div class="health-counter"><strong style="color:#C084FC">${st.filteredNoiseCount}</strong><span>Filtrelenen Hata</span></div>
          <div class="health-counter"><strong style="color:#F87171">${st.violationCount}</strong><span>Yakalanan İhlal</span></div>
        </div>
      `;
    }

    function renderSqlTable() {
      const head = document.getElementById('sql-table-head');
      const body = document.getElementById('sql-table-body');
      const queryEl = document.getElementById('sql-query-preview');
      const summaryEl = document.getElementById('sql-row-summary');
      const rzvCountEl = document.getElementById('sql-count-rzv');
      if (!head || !body) return;

      const metrics = engine.getMetrics();
      const tbl = engine.state.sqlActiveTable;
      const q = engine.state.sqlSearch;
      const stFilter = engine.state.sqlStatusFilter;

      if (rzvCountEl) rzvCountEl.textContent = String(engine.state.reservationHistory.length);

      if (tbl === 'otoparklar') {
        if (queryEl) queryEl.textContent = 'SELECT * FROM otoparklar WHERE otopark_id = 1;';
        if (summaryEl) summaryEl.textContent = '1 satır';
        head.innerHTML = `
          <tr>
            <th><code>otopark_id (PK)</code></th>
            <th><code>ad</code></th>
            <th><code>alan_m2</code></th>
            <th><code>toplam_kapasite</code></th>
            <th><code>dolu_sayisi</code></th>
            <th><code>bos_sayisi</code></th>
            <th><code>rezerve_sayisi</code></th>
            <th><code>engelli_bos</code></th>
            <th><code>doluluk_orani</code></th>
          </tr>
        `;
        body.innerHTML = `
          <tr class="${engine.state.lastChangedSpotId ? 'sql-row-flash' : ''}">
            <td><code>1</code></td>
            <td><strong>YOBÜ M.M.F. Pilot Otoparkı</strong></td>
            <td><code>832</code></td>
            <td><code>${metrics.total}</code></td>
            <td><span class="status-badge status-badge--occupied">${metrics.occupied}</span></td>
            <td><span class="status-badge status-badge--free">${metrics.free}</span></td>
            <td><span class="status-badge status-badge--reserved">${metrics.reserved}</span></td>
            <td><span class="status-badge status-badge--disabled">${metrics.disabledFree}</span></td>
            <td><code>%${metrics.occupancyFormatted}</code></td>
          </tr>
        `;
        return;
      }

      if (tbl === 'rezervasyonlar') {
        const rows = engine.state.reservationHistory.filter((r) => {
          if (q && !`${r.id} ${r.spotId} ${r.nodeId} ${r.dbStatus} ${r.spotType}`.toLowerCase().includes(q)) return false;
          return true;
        });
        if (queryEl) queryEl.textContent = `SELECT * FROM rezervasyonlar${q ? ` WHERE cep_id LIKE '%${q}%'` : ''} ORDER BY rezervasyon_id DESC;`;
        if (summaryEl) summaryEl.textContent = `${rows.length} satır`;

        head.innerHTML = `
          <tr>
            <th><code>rezervasyon_id (PK)</code></th>
            <th><code>cep_id (FK)</code></th>
            <th><code>node_id</code></th>
            <th><code>tip</code></th>
            <th><code>kalan_sure</code></th>
            <th><code>durum</code></th>
            <th><code>aktarilan_eski_cep</code></th>
            <th><code>olusturma</code></th>
          </tr>
        `;

        if (rows.length === 0) {
          body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#F5C7CE;padding:18px;">Henüz rezervasyon kaydı yok. Haritadan veya Jüri Demolarından bir rezervasyon başlatın.</td></tr>';
          return;
        }

        body.innerHTML = rows
          .map((r) => {
            const cls =
              r.dbStatus === 'AKTIF' ? 'status-badge--reserved' : r.dbStatus === 'ONAYLANDI' ? 'status-badge--pass' : 'status-badge--pending';
            const flash = r.spotId === engine.state.lastChangedSpotId ? 'sql-row-flash' : '';
            return `
              <tr class="${flash}">
                <td><code>${escapeHtml(r.id)}</code></td>
                <td><strong><code>${escapeHtml(r.spotId)}</code></strong></td>
                <td><code>${escapeHtml(r.nodeId)}</code></td>
                <td><code>${escapeHtml(r.spotType)}</code></td>
                <td><code data-rzv-clock="${r.id}">${r.dbStatus === 'AKTIF' ? formatCountdown(r.remainingSeconds) : '00:00'}</code></td>
                <td><span class="status-badge ${cls}">${escapeHtml(r.dbStatus)}</span></td>
                <td><code>${r.transferredFrom ? escapeHtml(r.transferredFrom) : 'NULL'}</code></td>
                <td><code>${escapeHtml(r.createdAt)}</code></td>
              </tr>
            `;
          })
          .join('');
        return;
      }

      // Varsayılan: park_cepleri (32 canlı satır)
      const filteredSpots = engine.state.spots.filter((s) => {
        if (stFilter !== 'ALL' && s.status !== stFilter) return false;
        if (q && !`${s.id} ${s.nodeId} ${s.status} ${s.type} ${s.row}`.toLowerCase().includes(q)) return false;
        return true;
      });

      const clauses = [];
      if (stFilter !== 'ALL') clauses.push(`durum = '${stFilter}'`);
      if (q) clauses.push(`(cep_id LIKE '%${q.toUpperCase()}%' OR node_id LIKE '%${q.toUpperCase()}%')`);
      if (queryEl) {
        queryEl.textContent = `SELECT * FROM park_cepleri${clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''} ORDER BY cep_id ASC;`;
      }
      if (summaryEl) summaryEl.textContent = `${filteredSpots.length} / 32 satır`;

      head.innerHTML = `
        <tr>
          <th><code>cep_id (PK)</code></th>
          <th><code>node_id (FK)</code></th>
          <th><code>sira</code></th>
          <th><code>tip</code></th>
          <th><code>son_mesafe_cm</code></th>
          <th><code>durum</code></th>
          <th><code>surus_m</code></th>
          <th><code>yurume_m</code></th>
          <th><code>maliyet</code></th>
          <th><code>guncelleme</code></th>
        </tr>
      `;

      body.innerHTML = filteredSpots
        .map((s) => {
          const badgeCls = s.status === 'BOS' ? 'status-badge--free' : s.status === 'DOLU' ? 'status-badge--occupied' : 'status-badge--reserved';
          const flash = s.id === engine.state.lastChangedSpotId ? 'sql-row-flash' : '';
          return `
            <tr class="${flash}">
              <td><strong><code>${s.id}</code></strong></td>
              <td><code>${s.nodeId}</code></td>
              <td><code>${s.row}</code></td>
              <td>${s.type === 'ENGELLI' ? '<span class="status-badge status-badge--disabled">ENGELLI</span>' : '<code>STANDART</code>'}</td>
              <td><code>${s.lastDistanceCm.toFixed(1)}</code></td>
              <td><span class="status-badge ${badgeCls}">${s.status === 'BOS' ? 'BOŞ' : s.status}</span></td>
              <td><code>${s.driveDistanceM.toFixed(1)}</code></td>
              <td><code>${s.distanceToEntranceM.toFixed(1)}</code></td>
              <td><code>${computeSpotCost(s).toFixed(2)}</code></td>
              <td><code>${escapeHtml(s.lastUpdated)}</code></td>
            </tr>
          `;
        })
        .join('');
    }

    function renderLogs() {
      const viewport = document.getElementById('system-log-terminal');
      const countEl = document.getElementById('log-count');
      if (!viewport) return;
      const filtered = getFilteredLogs();
      if (countEl) countEl.textContent = `${filtered.length} kayıt`;
      if (filtered.length === 0) {
        viewport.innerHTML = '<div style="color:#FCA5A5;">Seçili filtrede log kaydı bulunmuyor.</div>';
        return;
      }
      viewport.innerHTML = filtered
        .map((e) => `
          <div class="log-line">
            <span class="log-time">[${escapeHtml(e.time)}]</span>
            <span class="log-tag log-tag--${escapeHtml(e.category)}">${escapeHtml(e.category)}</span>
            <span class="log-msg">${escapeHtml(e.message)}</span>
            ${e.json ? `<span class="log-json">${escapeHtml(e.json)}</span>` : ''}
          </div>
        `)
        .join('');
    }

    /* ----------------------------------------------------------------------
       SEKME 3: SİMÜLATÖR + CANLI HC-SR04 SVG KESİTİ
       ---------------------------------------------------------------------- */
    function renderScaleCompareMode() {
      const mode = engine.state.scaleMode;
      document.querySelectorAll('.scale-mode-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.scaleMode === mode);
      });
      const wBox = document.querySelector('[data-scale-panel="wokwi"]');
      const fBox = document.querySelector('[data-scale-panel="field"]');
      if (wBox) wBox.hidden = mode === 'field';
      if (fBox) fBox.hidden = mode === 'wokwi';
    }

    function renderSimulatorPreview() {
      const spotSelect = document.getElementById('sim-spot-select');
      const numberInput = document.getElementById('sim-distance-input');
      const marker = document.getElementById('sim-threshold-marker');
      const ledRedEl = document.getElementById('sim-led-red');
      const ledGreenEl = document.getElementById('sim-led-green');
      const badgeEl = document.getElementById('sim-decision-badge');
      const jsonEl = document.getElementById('sim-json-preview');
      if (!spotSelect || !numberInput) return;

      const spot = engine.getSpot(spotSelect.value) || engine.state.spots[3];
      const rawVal = parseFloat(numberInput.value);
      const distance = Number.isNaN(rawVal) ? -1.0 : rawVal;
      const evalRes = evaluateSensorReading(spot, distance);

      if (marker) {
        const clamped = Math.max(-1, Math.min(50, distance));
        marker.style.left = `${((clamped - -1) / 51) * 100}%`;
      }
      if (ledRedEl) ledRedEl.classList.toggle('is-on', evalRes.ledRed);
      if (ledGreenEl) ledGreenEl.classList.toggle('is-on', evalRes.ledGreen);

      if (badgeEl) {
        badgeEl.className = 'sim-decision-badge';
        if (evalRes.action === 'FILTERED') {
          badgeEl.classList.add('sim-decision-badge--noise');
          badgeEl.textContent = 'GÜRÜLTÜ FİLTRELENİR';
        } else if (evalRes.action === 'HYSTERESIS') {
          badgeEl.classList.add('sim-decision-badge--hyst');
          badgeEl.textContent = `HİSTEREZİS ("${spot.status}")`;
        } else if (evalRes.sensorStatus === 'DOLU') {
          badgeEl.classList.add('sim-decision-badge--occupied');
          badgeEl.textContent = 'KARAR: DOLU';
        } else {
          badgeEl.classList.add('sim-decision-badge--free');
          badgeEl.textContent = 'KARAR: BOS';
        }
      }

      if (jsonEl) {
        if (evalRes.packetSent && evalRes.payload) jsonEl.textContent = JSON.stringify(evalRes.payload);
        else if (evalRes.action === 'FILTERED') jsonEl.textContent = '// PAKET GÖNDERİLMEZ (mesafe <= 0 cm)';
        else jsonEl.textContent = '// HİSTEREZİS (10.0–15.0 cm) — Durum korunur';
      }

      renderHcSr04CrossSection(spot, distance, evalRes);
    }

    function renderHcSr04CrossSection(spot, distanceCm, evalRes) {
      const stage = document.getElementById('hcsr04-svg-stage');
      const readoutEl = document.getElementById('svg-live-readout');
      if (!stage) return;

      const isNoise = evalRes.action === 'FILTERED';
      const isHyst = evalRes.action === 'HYSTERESIS';
      const isOcc = evalRes.action === 'UPDATE' && evalRes.sensorStatus === 'DOLU';
      const isFree = evalRes.action === 'UPDATE' && evalRes.sensorStatus === 'BOS';

      if (readoutEl) {
        readoutEl.textContent = `${distanceCm.toFixed(1)} cm · ${isNoise ? 'FİLTRELENDİ' : isHyst ? 'HİSTEREZİS' : evalRes.sensorStatus}`;
      }

      const sensorY = 56;
      const floorY = 196;
      const pxPerCm = (floorY - sensorY) / 50;
      const y10 = sensorY + 10 * pxPerCm;
      const y15 = sensorY + 15 * pxPerCm;
      const clampedCm = isNoise ? 22 : Math.max(2, Math.min(46, distanceCm));
      const targetTopY = Math.min(floorY - 26, sensorY + clampedCm * pxPerCm);
      const waveColor = isNoise ? '#EF4444' : isHyst ? '#F59E0B' : isOcc ? '#EF4444' : '#22C55E';

      const span = Math.max(18, (isFree ? floorY : targetTopY) - sensorY - 4);
      const waveArcs = isNoise
        ? `<g transform="translate(260, 120)"><circle cx="0" cy="0" r="22" fill="rgba(239,68,68,0.18)" stroke="#EF4444" stroke-width="2.4" stroke-dasharray="5 3" /><path d="M -10 -10 L 10 10 M 10 -10 L -10 10" stroke="#F87171" stroke-width="3.8" stroke-linecap="round" /></g>`
        : [0.28, 0.56, 0.84]
            .map((ratio, idx) => {
              const r = Math.max(12, span * ratio);
              const hw = Math.min(54, r * 0.68);
              const wy = sensorY + r;
              return `<path d="M ${260 - hw} ${wy - 6} Q 260 ${wy + 8} ${260 + hw} ${wy - 6}" class="sonar-wave sonar-wave--${idx + 1}" stroke="${waveColor}" />`;
            })
            .join('');

      const carOpacity = isFree ? 0.25 : isNoise ? 0.18 : 0.96;
      const carColor = isOcc ? '#EF4444' : isHyst ? '#F59E0B' : '#38BDF8';
      const dimEndY = isFree ? floorY : targetTopY;

      stage.innerHTML = `
        <svg viewBox="0 0 560 226" class="hcsr04-svg">
          <rect x="0" y="0" width="560" height="18" fill="#1E293B" />
          <text x="12" y="12.5" fill="#94A3B8" font-size="9.5" font-weight="700">ÜST MONTAJ (${spot.nodeId} · ${spot.id})</text>
          <rect x="34" y="${y10}" width="492" height="${y15 - y10}" fill="rgba(245, 158, 11, 0.16)" />
          <line x1="34" y1="${y10}" x2="526" y2="${y10}" stroke="#EF4444" stroke-dasharray="5 4" />
          <line x1="34" y1="${y15}" x2="526" y2="${y15}" stroke="#22C55E" stroke-dasharray="5 4" />
          <text x="40" y="${y10 - 4}" fill="#FCA5A5" font-size="9" font-weight="800">10.0 cm DOLU</text>
          <text x="40" y="${y15 + 11}" fill="#86EFAC" font-size="9" font-weight="800">15.0 cm BOŞ</text>
          <g transform="translate(212, 18)">
            <rect x="0" y="4" width="96" height="32" rx="5" fill="#1D4ED8" stroke="#60A5FA" stroke-width="1.4" />
            <circle cx="24" cy="24" r="9.5" fill="#CBD5E1" stroke="#475569" stroke-width="2" />
            <circle cx="72" cy="24" r="9.5" fill="#CBD5E1" stroke="#475569" stroke-width="2" />
            <text x="48" y="13" text-anchor="middle" fill="#FFFFFF" font-size="8" font-weight="800" font-family="monospace">HC-SR04</text>
          </g>
          <g transform="translate(334, 22)">
            <rect x="0" y="0" width="88" height="30" rx="5" fill="#0F172A" stroke="#334155" />
            <circle cx="22" cy="15" r="6" fill="${evalRes.ledRed ? '#EF4444' : '#475569'}" />
            <circle cx="66" cy="15" r="6" fill="${evalRes.ledGreen ? '#22C55E' : '#475569'}" />
          </g>
          ${waveArcs}
          <g opacity="${carOpacity}" transform="translate(178, ${targetTopY})">
            <path d="M 16 14 L 34 2 L 128 2 L 146 14 L 160 16 Q 166 18 166 25 L 166 36 L 0 36 L 0 25 Q 0 18 6 16 Z" fill="${carColor}" stroke="#F8FAFC" stroke-width="1.2" />
            <circle cx="34" cy="36" r="10" fill="#0F172A" stroke="#CBD5E1" stroke-width="2" />
            <circle cx="132" cy="36" r="10" fill="#0F172A" stroke="#CBD5E1" stroke-width="2" />
          </g>
          ${isNoise ? '' : `<line x1="398" y1="${sensorY}" x2="398" y2="${dimEndY}" stroke="#38BDF8" stroke-width="1.8" /><rect x="408" y="${(sensorY + dimEndY) / 2 - 11}" width="84" height="22" rx="5" fill="#0F2A4A" stroke="#38BDF8" /><text x="450" y="${(sensorY + dimEndY) / 2 + 3.5}" text-anchor="middle" fill="#E0F2FE" font-size="11" font-weight="800" font-family="monospace">${distanceCm.toFixed(1)} cm</text>`}
          <rect x="0" y="${floorY}" width="560" height="30" fill="#1E293B" />
          <text x="280" y="${floorY + 18}" text-anchor="middle" fill="#94A3B8" font-size="10" font-weight="700">PARK CEBİ ZEMİNİ</text>
        </svg>
      `;
    }

    function renderTestMatrix() {
      const tbody = document.getElementById('test-matrix-body');
      if (!tbody) return;
      tbody.innerHTML = Data.TEST_SCENARIOS.map((sc) => {
        const rec = engine.state.testResults[sc.id];
        const statusCell = rec
          ? `<span class="status-badge ${rec.passed ? 'status-badge--pass' : 'status-badge--occupied'}">${rec.passed ? 'BAŞARILI' : 'HATA'}</span>`
          : '<span class="status-badge status-badge--pending">Bekliyor</span>';
        return `
          <tr>
            <td><strong>${sc.id}</strong></td>
            <td><code>${sc.spotId}</code></td>
            <td><code>${sc.distanceCm.toFixed(1)} cm</code></td>
            <td>${escapeHtml(sc.expectedSummary)}</td>
            <td>${rec ? escapeHtml(rec.observedText) : '<span style="color:#F5C7CE;">—</span>'}</td>
            <td>${statusCell}</td>
          </tr>
        `;
      }).join('');
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBrowserApp);
    else initBrowserApp();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      computeMetrics,
      computeSpotCost,
      rankCandidateSpots,
      evaluateSensorReading,
      findNearestFreeSpot,
      createParkingEngine
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
