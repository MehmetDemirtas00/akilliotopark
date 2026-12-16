/**
 * data.js — YOBÜ M.M.F. Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi
 *
 * İçerik:
 * 1) Değişmez proje sabitleri, 32 park cebi geometrisi (sürüş/yürüme/maliyet)
 * 2) 4 ESP32 Sensor Node, güç bütçesi, saatlik doluluk ve sürdürülebilirlik sabitleri
 * 3) Test senaryoları (TS-01..TS-04), mimari katmanlar, ekip ve ESP32 C++ kodu
 * 4) Harici kütüphanesiz gerçek ISO/IEC 18004 QR Kod SVG üreticisi (Sürüm 1–10)
 * 5) Dış resim gerektirmeyen 6 adet yüksek kaliteli vektörel mühendislik paftası
 */

(function (globalScope) {
  'use strict';

  const PROJECT_META = Object.freeze({
    university: 'Yozgat Bozok Üniversitesi – Erdoğan Akdağ Kampüsü',
    faculty: 'Mühendislik-Mimarlık Fakültesi (M.M.F.)',
    systemName: 'Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi',
    shortName: 'YOBÜ M.M.F. Akıllı Otopark',
    fullTitle:
      'Yozgat Bozok Üniversitesi – Erdoğan Akdağ Kampüsü | Mühendislik-Mimarlık Fakültesi (M.M.F.) Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi',
    areaSqm: 832,
    lengthM: 52.0,
    widthM: 16.0,
    corridorWidthM: 6.0,
    totalCapacity: 32,
    standardCapacity: 30,
    disabledCapacity: 2,
    occupiedThresholdCm: 10.0,
    freeThresholdCm: 15.0,
    reservationDurationSec: 900,
    drivingSpeedMps: 2.8,
    walkingSpeedMps: 1.25,
    accessibleWalkSpeedMps: 0.95,
    driveWeight: 0.4,
    walkWeight: 0.6,
    savedMinPerGuidance: 2.5,
    savedCo2GramsPerGuidance: 45,
    prototypeScaleNote:
      '<10 cm / >15 cm değerleri Wokwi prototip/maket eşikleridir; gerçek sahada 2.20 m üst montaj bandına ölçeklenir.'
  });

  // Kesin Başlangıç Durumu: 11 BOŞ (Üst Sıra: 6, Alt Sıra: 5), 21 DOLU, 1 Engelli Boş (P-02)
  const INITIAL_FREE_SPOT_IDS = Object.freeze([
    'P-02', 'P-04', 'P-08', 'P-10', 'P-11', 'P-15',
    'P-19', 'P-20', 'P-22', 'P-25', 'P-32'
  ]);

  const DISABLED_SPOT_IDS = Object.freeze(['P-01', 'P-02']);
  const MAIN_ENTRANCE_COORD = Object.freeze({ x: 26.0, y: 0.0 });

  const ESP32_NODES = Object.freeze([
    {
      id: 'NODE-1',
      name: 'ESP32 Sensor Node 1',
      row: 'UST',
      rangeLabel: 'P-01 – P-08',
      startSpot: 1,
      endSpot: 8,
      ip: '10.42.10.101',
      wifiSsid: 'YOBU-KAMPUS-IOT',
      rssiDbm: -54,
      nominalCurrentMa: 270,
      supplyMaxMa: 2000,
      powerSpec: '5V / 2A Regüle',
      sensorsSpec: '8× HC-SR04 Ultrasonik',
      ledSpec: '8× Kırmızı/Yeşil LED + 220 Ω'
    },
    {
      id: 'NODE-2',
      name: 'ESP32 Sensor Node 2',
      row: 'UST',
      rangeLabel: 'P-09 – P-16',
      startSpot: 9,
      endSpot: 16,
      ip: '10.42.10.102',
      wifiSsid: 'YOBU-KAMPUS-IOT',
      rssiDbm: -57,
      nominalCurrentMa: 280,
      supplyMaxMa: 2000,
      powerSpec: '5V / 2A Regüle',
      sensorsSpec: '8× HC-SR04 Ultrasonik',
      ledSpec: '8× Kırmızı/Yeşil LED + 220 Ω'
    },
    {
      id: 'NODE-3',
      name: 'ESP32 Sensor Node 3',
      row: 'ALT',
      rangeLabel: 'P-17 – P-24',
      startSpot: 17,
      endSpot: 24,
      ip: '10.42.10.103',
      wifiSsid: 'YOBU-KAMPUS-IOT',
      rssiDbm: -60,
      nominalCurrentMa: 265,
      supplyMaxMa: 2000,
      powerSpec: '5V / 2A Regüle',
      sensorsSpec: '8× HC-SR04 Ultrasonik',
      ledSpec: '8× Kırmızı/Yeşil LED + 220 Ω'
    },
    {
      id: 'NODE-4',
      name: 'ESP32 Sensor Node 4',
      row: 'ALT',
      rangeLabel: 'P-25 – P-32',
      startSpot: 25,
      endSpot: 32,
      ip: '10.42.10.104',
      wifiSsid: 'YOBU-KAMPUS-IOT',
      rssiDbm: -58,
      nominalCurrentMa: 285,
      supplyMaxMa: 2000,
      powerSpec: '5V / 2A Regüle',
      sensorsSpec: '8× HC-SR04 Ultrasonik',
      ledSpec: '8× Kırmızı/Yeşil LED + 220 Ω'
    }
  ]);

  const HOURLY_OCCUPANCY_PROFILE = Object.freeze([
    { hour: '08:00', percent: 34.4, isPeak: false, isLive: false, note: 'Erken personel girişi' },
    { hour: '09:00', percent: 84.4, isPeak: true,  isLive: false, note: 'Sabah ders girişi piki' },
    { hour: '10:00', percent: 78.1, isPeak: false, isLive: false, note: 'Ders bloğu stabil' },
    { hour: '11:00', percent: 90.6, isPeak: true,  isLive: false, note: 'Günün en yoğun ders saati' },
    { hour: '12:00', percent: 62.5, isPeak: false, isLive: false, note: 'Öğle arası çıkışları' },
    { hour: '13:00', percent: 81.3, isPeak: true,  isLive: false, note: 'Öğleden sonra ders piki' },
    { hour: '14:00', percent: 65.6, isPeak: false, isLive: true,  note: 'Canlı anlık ölçüm sütunu' },
    { hour: '15:00', percent: 59.4, isPeak: false, isLive: false, note: 'Laboratuvar sonrası akış' },
    { hour: '16:00', percent: 46.9, isPeak: false, isLive: false, note: 'Akşamüstü azalış' },
    { hour: '17:00', percent: 31.3, isPeak: false, isLive: false, note: 'Mesai bitişi' },
    { hour: '18:00', percent: 18.8, isPeak: false, isLive: false, note: 'Akşam düşük yoğunluk' }
  ]);

  const HARDWARE_POWER_SPECS = Object.freeze({
    nodeNominalRangeMa: '250–300 mA',
    nodeNominalAvgMa: 275,
    supplyVoltageV: 5,
    supplyCurrentMa: 2000,
    totalNodes: 4,
    baseWifiLatencyMs: 14
  });

  const INITIAL_DISTANCES_CM = Object.freeze({
    'P-01': 6.4,  'P-02': 42.0, 'P-03': 5.8,  'P-04': 28.5,
    'P-05': 7.1,  'P-06': 6.2,  'P-07': 5.5,  'P-08': 34.2,
    'P-09': 6.9,  'P-10': 31.4, 'P-11': 36.8, 'P-12': 7.4,
    'P-13': 5.9,  'P-14': 6.6,  'P-15': 38.1, 'P-16': 8.2,
    'P-17': 6.1,  'P-18': 5.3,  'P-19': 29.7, 'P-20': 33.5,
    'P-21': 7.8,  'P-22': 35.0, 'P-23': 6.5,  'P-24': 5.7,
    'P-25': 39.4, 'P-26': 6.0,  'P-27': 7.2,  'P-28': 5.6,
    'P-29': 6.8,  'P-30': 8.1,  'P-31': 6.3,  'P-32': 41.2
  });

  function padSpotNumber(num) {
    return 'P-' + String(num).padStart(2, '0');
  }

  function getNodeIdForSpotNumber(num) {
    if (num <= 8) return 'NODE-1';
    if (num <= 16) return 'NODE-2';
    if (num <= 24) return 'NODE-3';
    return 'NODE-4';
  }

  function computeSpotGeometry(num) {
    const isTop = num <= 16;
    let widthM = 2.5;
    let centerX = 0;
    let centerY = 0;

    if (isTop) {
      let cursorX = 5.0;
      for (let i = 1; i < num; i += 1) {
        cursorX += i <= 2 ? 3.5 : 2.5;
      }
      widthM = num <= 2 ? 3.5 : 2.5;
      centerX = cursorX + widthM / 2;
      centerY = 2.5;
    } else {
      const idx = num - 17;
      widthM = 2.5;
      centerX = 6.0 + idx * widthM + widthM / 2;
      centerY = 13.5;
    }

    const driveDistanceM = Number((centerX + 3.5).toFixed(1));
    const driveTimeSec = Math.max(3, Math.round(driveDistanceM / PROJECT_META.drivingSpeedMps));

    const dxToEntrance = Math.abs(centerX - MAIN_ENTRANCE_COORD.x);
    const walkDistanceM = Number((isTop ? 4.0 + dxToEntrance : 15.0 + dxToEntrance).toFixed(1));
    const walkSpeed = num <= 2 ? PROJECT_META.accessibleWalkSpeedMps : PROJECT_META.walkingSpeedMps;
    const walkTimeSec = Math.max(4, Math.round(walkDistanceM / walkSpeed));
    const costScore = Number(
      (driveDistanceM * PROJECT_META.driveWeight + walkDistanceM * PROJECT_META.walkWeight).toFixed(2)
    );

    return {
      row: isTop ? 'UST' : 'ALT',
      widthM,
      lengthM: 5.0,
      coord: { x: Number(centerX.toFixed(2)), y: centerY },
      driveDistanceM,
      driveTimeSec,
      distanceToEntranceM: walkDistanceM,
      walkTimeSec,
      costScore
    };
  }

  function createInitialSpots(timestampLabel) {
    const updatedAt = timestampLabel || 'Başlangıç';
    const freeSet = new Set(INITIAL_FREE_SPOT_IDS);
    const disabledSet = new Set(DISABLED_SPOT_IDS);
    const spots = [];

    for (let num = 1; num <= 32; num += 1) {
      const id = padSpotNumber(num);
      const isFree = freeSet.has(id);
      const isDisabled = disabledSet.has(id);
      const status = isFree ? 'BOS' : 'DOLU';
      const geom = computeSpotGeometry(num);

      spots.push({
        id,
        number: num,
        row: geom.row,
        nodeId: getNodeIdForSpotNumber(num),
        type: isDisabled ? 'ENGELLI' : 'STANDART',
        widthM: geom.widthM,
        lengthM: geom.lengthM,
        coord: geom.coord,
        driveDistanceM: geom.driveDistanceM,
        driveTimeSec: geom.driveTimeSec,
        distanceToEntranceM: geom.distanceToEntranceM,
        walkTimeSec: geom.walkTimeSec,
        costScore: geom.costScore,
        status,
        lastDistanceCm: INITIAL_DISTANCES_CM[id],
        ledRed: status === 'DOLU',
        ledGreen: status === 'BOS',
        lastUpdated: updatedAt
      });
    }

    return spots;
  }

  const TEST_SCENARIOS = Object.freeze([
    {
      id: 'TS-01',
      name: 'Boş Park',
      spotId: 'P-04',
      distanceCm: 28.5,
      expectedStatus: 'BOS',
      expectedPacket: true,
      expectedSummary: 'Yeşil LED, status: "BOS", HTTP POST gönderilir'
    },
    {
      id: 'TS-02',
      name: 'Araç Park Etme',
      spotId: 'P-04',
      distanceCm: 5.4,
      expectedStatus: 'DOLU',
      expectedPacket: true,
      expectedSummary: 'Kırmızı LED, status: "DOLU", HTTP POST gönderilir'
    },
    {
      id: 'TS-03',
      name: 'Engelli Boş',
      spotId: 'P-02',
      distanceCm: 42.0,
      expectedStatus: 'BOS',
      expectedPacket: true,
      expectedSummary: 'Engelli cebi Yeşil LED, status: "BOS", HTTP POST gönderilir'
    },
    {
      id: 'TS-04',
      name: 'Gürültü/Yankı Hatası',
      spotId: 'P-04',
      distanceCm: -1.0,
      expectedStatus: 'FILTRELENDI',
      expectedPacket: false,
      expectedSummary: 'Filtrelendi, paket gönderilmedi, önceki durum korundu'
    }
  ]);

  const ARCHITECTURE_LAYERS = Object.freeze([
    {
      step: '01',
      title: 'Mekânsal Planlama Katmanı',
      badge: '52.00 m × 16.00 m',
      summary:
        'Erdoğan Akdağ Kampüsü M.M.F. önü ~832 m² pilot açık otopark geometrisi, engelsiz rampa bağlantısı ve yaya-araç ayrımı.',
      items: [
        '30 Standart park cebi (2.50 m × 5.00 m) + 2 Engelli park cebi (3.50 m × 5.00 m)',
        'Ortada 6.00 m genişliğinde tek yönlü sirkülasyon koridoru (soldan giriş, sağdan çıkış)',
        'Üst kenarda M.M.F. Ana Girişine kesintisiz Yaya Bağlantı Yolu ve engelsiz erişim',
        'Alt kenarda Kampüs İçi Ring Yolu (Atatürk Yolu) bağlantısı'
      ]
    },
    {
      step: '02',
      title: 'Donanım ve Algılama Katmanı',
      badge: '4× ESP32 • 32× HC-SR04',
      summary:
        'Kişisel veri gizliliğini koruyan, temassız ultrasonik mesafe algılama ve saha içi çift LED geri bildirim altyapısı.',
      items: [
        '4 adet ESP32 Sensor Node (NODE-1..NODE-4), her düğümde 8 park cebi yönetimi',
        '32 adet HC-SR04 ultrasonik mesafe sensörü ile temassız doluluk tespiti',
        '32 adet Kırmızı/Yeşil durum LED’i + 220 Ω akım sınırlama direnci',
        'Düğüm başı ~250–300 mA yükte 5V / 2A regüle besleme ve Kampüs Wi-Fi iletişimi'
      ]
    },
    {
      step: '03',
      title: 'Veri ve İş Mantığı Katmanı',
      badge: 'Tek Doğru Kaynak & JSON',
      summary:
        'Gürültü filtresi, histerezis kararlılığı, ağırlıklı maliyet puanlaması, tek JSON protokolü ve rezervasyon/ihlal motoru.',
      items: [
        'Tek doğru kaynak: Tüm sayaç ve doluluk oranları anlık 32 cep dizisinden hesaplanır',
        'Maliyet puanlama fonksiyonu: Maliyet = Sürüş_m × 0.4 + Yürüme_m × 0.6',
        'Gürültü filtresi (≤ 0 cm reddedilir) ve histerezis ölü bandı (10.0–15.0 cm)',
        '15 dk geri sayımlı rezervasyon, süre aşımı iadesi ve yetkisiz park ihlalinde otomatik aktarım'
      ]
    },
    {
      step: '04',
      title: 'Kullanıcı Arayüzü ve Yönlendirme',
      badge: 'Canlı Harita & Paftalar',
      summary:
        'Sürücüler, kampüs yöneticileri ve jüri sunumları için sade, tek ekrana sığan etkileşimli kontrol merkezi.',
      items: [
        'Canlı LED giriş göstergesi, hareketli giriş bariyeri, sürüş rotası ve yaya erişim aksı',
        'Yönetici panelinde sürdürülebilirlik kazanımları, canlı SQL tabloları ve JSON log konsolu',
        'Dış dosya gerektirmeyen 6 adet yazdırılabilir vektörel mühendislik paftası',
        'Harici kütüphanesiz gerçek QR kod üretici, canlı HC-SR04 kesiti ve TS-01..TS-04 matrisi'
      ]
    }
  ]);

  const DATA_FLOW_STEPS = Object.freeze([
    {
      index: '1',
      title: 'HC-SR04 Sensör',
      subtitle: 'Mesafe Algılama',
      detail: 'Ultrasonik yankı süresiyle cm cinsinden temassız mesafe ölçümü.'
    },
    {
      index: '2',
      title: 'ESP32 Sensor Node',
      subtitle: 'Filtre & Histerezis',
      detail: '≤ 0 cm yankı hatası elenir; <10 cm DOLU, >15 cm BOS, 10–15 cm ölü bant.'
    },
    {
      index: '3',
      title: 'Kampüs Wi-Fi',
      subtitle: 'HTTP POST (JSON)',
      detail: '{"node_id":"NODE-1","spot_id":"P-04","distance_cm":6.8,"status":"DOLU"}'
    },
    {
      index: '4',
      title: 'Sunucu API & Motor',
      subtitle: 'Tek Kaynak & Puanlama',
      detail: '32 cep durumunu günceller, maliyet puanı hesaplar, ihlal aktarımını yönetir.'
    },
    {
      index: '5',
      title: 'Canlı Harita & SQL',
      subtitle: 'Dinamik Yönlendirme',
      detail: 'Giriş bariyeri, sürüş/yaya rotası, canlı SQL tabloları ve yönetici paneli güncellenir.'
    }
  ]);

  const TEAM_MEMBERS = Object.freeze([
    {
      name: 'Hamza Yeşilyurt',
      studentId: '16008124062',
      department: 'Bilgisayar Mühendisliği',
      role: 'Algoritma Tasarımı ve Veri Mantığı'
    },
    {
      name: 'Mehmet Demirtaş',
      studentId: '16008124061',
      department: 'Bilgisayar Mühendisliği',
      role: 'Sistem Kodlaması ve Arayüz'
    },
    {
      name: 'Büşra Meral',
      studentId: '16006124008',
      department: 'Elektrik-Elektronik Mühendisliği',
      role: 'Donanım ve Sensör Altyapısı'
    },
    {
      name: 'Ayça Çakır',
      studentId: '16005124014',
      department: 'Şehir ve Bölge Planlama',
      role: 'Mekânsal Analiz ve Otopark Organizasyonu'
    }
  ]);

  const ESP32_CPP_CODE = `// YOBU M.M.F. Pilot Akilli Otopark - ESP32 Sensor Node (8 Cep)
// Prototip Esikleri: <10.0 cm DOLU | >15.0 cm BOS | 10.0-15.0 cm Histerezis
// Not: Gercek sahada 2.20 m ust montaj bandina olceklenir (~70 cm arac tavani).

#include <WiFi.h>
#include <HTTPClient.h>

const char* WIFI_SSID   = "YOBU-KAMPUS-IOT";
const char* API_URL     = "http://10.42.10.10:8080/api/v1/telemetry";
const char* NODE_ID     = "NODE-1"; // NODE-1..NODE-4 (her biri 8 park cebi)

const float THRESHOLD_OCCUPIED_CM = 10.0f;
const float THRESHOLD_FREE_CM     = 15.0f;

const uint8_t SHARED_TRIG_PIN = 4;   // 8x HC-SR04 ortak tetikleme pini
const uint8_t LED_DATA_PIN    = 23;  // 2x 74HC595 seri veri (16 LED + 220 Ohm)
const uint8_t LED_CLOCK_PIN   = 18;  // 74HC595 saat pini
const uint8_t LED_LATCH_PIN   = 5;   // 74HC595 mandal pini

struct SpotChannel {
  const char* spotId;
  uint8_t echoPin;      // Yalnizca gecerli ESP32 giris pinleri
  String  lastStatus;   // "BOS" veya "DOLU"
};

SpotChannel spots[8] = {
  {"P-01", 34, "DOLU"}, {"P-02", 35, "BOS"},
  {"P-03", 36, "DOLU"}, {"P-04", 39, "BOS"},
  {"P-05", 32, "DOLU"}, {"P-06", 33, "DOLU"},
  {"P-07", 25, "DOLU"}, {"P-08", 26, "BOS"}
};

float measureDistanceCm(uint8_t echoPin) {
  digitalWrite(SHARED_TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(SHARED_TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(SHARED_TRIG_PIN, LOW);

  unsigned long duration = pulseIn(echoPin, HIGH, 25000UL);
  if (duration == 0UL) {
    return -1.0f; // Yanki zaman asimi / gecersiz olcum
  }
  return (duration * 0.0343f) / 2.0f;
}

void refreshAllLeds() {
  uint8_t redMask = 0;
  uint8_t greenMask = 0;
  for (uint8_t i = 0; i < 8; i++) {
    if (spots[i].lastStatus == "DOLU") {
      redMask |= (1 << i);
    } else {
      greenMask |= (1 << i);
    }
  }
  digitalWrite(LED_LATCH_PIN, LOW);
  shiftOut(LED_DATA_PIN, LED_CLOCK_PIN, MSBFIRST, greenMask);
  shiftOut(LED_DATA_PIN, LED_CLOCK_PIN, MSBFIRST, redMask);
  digitalWrite(LED_LATCH_PIN, HIGH);
}

void sendTelemetryJson(const SpotChannel& spot, float distanceCm) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(API_URL);
  http.addHeader("Content-Type", "application/json");

  char payload[128];
  snprintf(
    payload, sizeof(payload),
    "{\\"node_id\\":\\"%s\\",\\"spot_id\\":\\"%s\\",\\"distance_cm\\":%.1f,\\"status\\":\\"%s\\"}",
    NODE_ID, spot.spotId, distanceCm, spot.lastStatus.c_str()
  );

  http.POST(payload);
  http.end();
}

void processSpot(SpotChannel& spot) {
  float distanceCm = measureDistanceCm(spot.echoPin);

  // 1) Gurultu / yanki hatasi filtresi: <= 0 cm paketsiz reddedilir
  if (distanceCm <= 0.0f) {
    Serial.printf("[%s | %s] %.1f cm -> Gurultu/Hatali Olcum Filtrelendi\\n",
                  NODE_ID, spot.spotId, distanceCm);
    return;
  }

  // 2) Histerezis (olu bant: 10.0 cm <= d <= 15.0 cm)
  if (distanceCm >= THRESHOLD_OCCUPIED_CM && distanceCm <= THRESHOLD_FREE_CM) {
    return;
  }

  // 3) Esik degerlendirmesi (< 10.0 cm DOLU, > 15.0 cm BOS)
  spot.lastStatus = (distanceCm < THRESHOLD_OCCUPIED_CM) ? "DOLU" : "BOS";
  refreshAllLeds();
  sendTelemetryJson(spot, distanceCm);
}`;

  /* ========================================================================
     SAF JAVASCRIPT ISO/IEC 18004 QR KOD ÜRETİCİSİ (ECC LEVEL L, SÜRÜM 1–10)
     Harici kütüphane olmadan akıllı telefonların okuyabileceği gerçek QR üretir.
     ======================================================================== */
  const QREncoder = (function () {
    const GF_EXP = new Uint8Array(512);
    const GF_LOG = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) {
      GF_EXP[i] = GF_EXP[i - 255];
    }

    function gfMul(a, b) {
      if (a === 0 || b === 0) return 0;
      return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGeneratorPoly(ecCount) {
      let poly = [1];
      for (let i = 0; i < ecCount; i += 1) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j += 1) {
          next[j] ^= poly[j];
          next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
      }
      return poly;
    }

    function rsCompute(dataBytes, ecCount) {
      const gen = rsGeneratorPoly(ecCount);
      const rem = new Uint8Array(ecCount);
      for (let i = 0; i < dataBytes.length; i += 1) {
        const factor = dataBytes[i] ^ rem[0];
        for (let j = 0; j < ecCount - 1; j += 1) {
          rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
        }
        rem[ecCount - 1] = gfMul(gen[ecCount], factor);
      }
      return rem;
    }

    // ISO-18004 ECC Level L (01): [ver, totalDataCodewords, ecPerBlock, blocksSpec]
    const VERSION_SPECS = [
      null,
      { cap: 17,  dataCw: 19,  ecCw: 7,  blocks: [[1, 19]], align: [] },
      { cap: 32,  dataCw: 34,  ecCw: 10, blocks: [[1, 34]], align: [6, 18] },
      { cap: 53,  dataCw: 55,  ecCw: 15, blocks: [[1, 55]], align: [6, 22] },
      { cap: 78,  dataCw: 80,  ecCw: 20, blocks: [[1, 80]], align: [6, 26] },
      { cap: 106, dataCw: 108, ecCw: 26, blocks: [[1, 108]], align: [6, 30] },
      { cap: 134, dataCw: 136, ecCw: 18, blocks: [[2, 68]], align: [6, 34] },
      { cap: 154, dataCw: 156, ecCw: 20, blocks: [[2, 78]], align: [6, 22, 38] },
      { cap: 192, dataCw: 194, ecCw: 24, blocks: [[2, 97]], align: [6, 24, 42] },
      { cap: 230, dataCw: 232, ecCw: 30, blocks: [[2, 116]], align: [6, 26, 46] },
      { cap: 271, dataCw: 274, ecCw: 18, blocks: [[2, 68], [2, 69]], align: [6, 28, 50] }
    ];

    function stringToUtf8Bytes(str) {
      const bytes = [];
      for (let i = 0; i < str.length; i += 1) {
        let code = str.charCodeAt(i);
        if (code < 0x80) {
          bytes.push(code);
        } else if (code < 0x800) {
          bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
          const next = str.charCodeAt(++i);
          const cp = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
          bytes.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 0x3f),
            0x80 | ((cp >> 6) & 0x3f),
            0x80 | (cp & 0x3f)
          );
        } else {
          bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }
      return bytes;
    }

    function encodeFormatBits(maskIdx) {
      // ECC Level L = 01
      const data = (0b01 << 3) | maskIdx;
      let rem = data << 10;
      const poly = 0x537;
      for (let i = 14; i >= 10; i -= 1) {
        if ((rem >> i) & 1) rem ^= poly << (i - 10);
      }
      return ((data << 10) | rem) ^ 0x5412;
    }

    function encodeVersionBits(version) {
      let rem = version << 12;
      const poly = 0x1f25;
      for (let i = 17; i >= 12; i -= 1) {
        if ((rem >> i) & 1) rem ^= poly << (i - 12);
      }
      return (version << 12) | rem;
    }

    function buildCodewords(bytes, version) {
      const spec = VERSION_SPECS[version];
      const bits = [];
      const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
      };

      pushBits(0b0100, 4); // Byte mode
      pushBits(bytes.length, version >= 10 ? 16 : 8);
      for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

      const maxDataBits = spec.dataCw * 8;
      const termLen = Math.min(4, maxDataBits - bits.length);
      for (let i = 0; i < termLen; i += 1) bits.push(0);
      while (bits.length % 8 !== 0) bits.push(0);

      const dataCodewords = [];
      for (let i = 0; i < bits.length; i += 8) {
        let b = 0;
        for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
        dataCodewords.push(b);
      }
      let padToggle = 0;
      while (dataCodewords.length < spec.dataCw) {
        dataCodewords.push(padToggle === 0 ? 0xec : 0x11);
        padToggle ^= 1;
      }

      const dataBlocks = [];
      const ecBlocks = [];
      let offset = 0;
      for (const [count, cwLen] of spec.blocks) {
        for (let b = 0; b < count; b += 1) {
          const slice = dataCodewords.slice(offset, offset + cwLen);
          offset += cwLen;
          dataBlocks.push(slice);
          ecBlocks.push(rsCompute(slice, spec.ecCw));
        }
      }

      const result = [];
      const maxBlockLen = Math.max(...dataBlocks.map((b) => b.length));
      for (let i = 0; i < maxBlockLen; i += 1) {
        for (const blk of dataBlocks) {
          if (i < blk.length) result.push(blk[i]);
        }
      }
      for (let i = 0; i < spec.ecCw; i += 1) {
        for (const ec of ecBlocks) {
          result.push(ec[i]);
        }
      }
      return result;
    }

    function applyMaskFormula(maskIdx, r, c) {
      switch (maskIdx) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
      }
    }

    function scorePenalty(mat, size) {
      let score = 0;
      // Rule 1: runs of 5+ same-color modules
      for (let r = 0; r < size; r += 1) {
        let run = 1;
        for (let c = 1; c < size; c += 1) {
          if (mat[r][c] === mat[r][c - 1]) {
            run += 1;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let c = 0; c < size; c += 1) {
        let run = 1;
        for (let r = 1; r < size; r += 1) {
          if (mat[r][c] === mat[r - 1][c]) {
            run += 1;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      // Rule 2: 2x2 blocks
      for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      // Rule 4: dark ratio balance
      let dark = 0;
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) if (mat[r][c]) dark += 1;
      }
      const pct = (dark * 100) / (size * size);
      score += Math.floor(Math.abs(pct - 50) / 5) * 10;
      return score;
    }

    function generateMatrix(text) {
      const cleanText = String(text || 'https://yobu.edu.tr').trim() || 'https://yobu.edu.tr';
      let bytes = stringToUtf8Bytes(cleanText);
      if (bytes.length > 271) {
        bytes = bytes.slice(0, 271);
      }

      let version = 1;
      while (version <= 10 && VERSION_SPECS[version].cap < bytes.length) {
        version += 1;
      }
      if (version > 10) version = 10;

      const size = 17 + 4 * version;
      const spec = VERSION_SPECS[version];
      const base = Array.from({ length: size }, () => new Uint8Array(size));
      const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

      const setFunc = (r, c, dark) => {
        if (r < 0 || c < 0 || r >= size || c >= size) return;
        base[r][c] = dark ? 1 : 0;
        isFunc[r][c] = 1;
      };

      // Finder patterns + separators
      const placeFinder = (row, col) => {
        for (let dr = -1; dr <= 7; dr += 1) {
          for (let dc = -1; dc <= 7; dc += 1) {
            const rr = row + dr;
            const cc = col + dc;
            if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
            const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
            const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
            const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
            setFunc(rr, cc, inOuter && (isBorder || isCenter));
          }
        }
      };
      placeFinder(0, 0);
      placeFinder(0, size - 7);
      placeFinder(size - 7, 0);

      // Alignment patterns
      for (const ar of spec.align) {
        for (const ac of spec.align) {
          if (isFunc[ar][ac]) continue;
          for (let dr = -2; dr <= 2; dr += 1) {
            for (let dc = -2; dc <= 2; dc += 1) {
              const dist = Math.max(Math.abs(dr), Math.abs(dc));
              setFunc(ar + dr, ac + dc, dist === 2 || dist === 0);
            }
          }
        }
      }

      // Timing patterns
      for (let i = 8; i < size - 8; i += 1) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
      }

      // Dark module
      setFunc(4 * version + 9, 8, true);

      // Reserve format info bits
      for (let i = 0; i < 9; i += 1) {
        if (i !== 6) {
          isFunc[8][i] = 1;
          isFunc[i][8] = 1;
        }
      }
      for (let i = size - 8; i < size; i += 1) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }

      // Version info (version >= 7)
      if (version >= 7) {
        const vBits = encodeVersionBits(version);
        for (let i = 0; i < 18; i += 1) {
          const bit = (vBits >> i) & 1;
          const r = Math.floor(i / 3);
          const c = size - 11 + (i % 3);
          setFunc(r, c, bit === 1);
          setFunc(c, r, bit === 1);
        }
      }

      // Place data bits zig-zag
      const codewords = buildCodewords(bytes, version);
      let bitIdx = 0;
      const totalBits = codewords.length * 8;
      let upward = true;

      for (let col = size - 1; col >= 1; col -= 2) {
        if (col === 6) col = 5;
        for (let step = 0; step < size; step += 1) {
          const r = upward ? size - 1 - step : step;
          for (let dx = 0; dx < 2; dx += 1) {
            const c = col - dx;
            if (!isFunc[r][c]) {
              let dark = 0;
              if (bitIdx < totalBits) {
                dark = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
                bitIdx += 1;
              }
              base[r][c] = dark;
            }
          }
        }
        upward = !upward;
      }

      // Evaluate all 8 masks and pick the lowest penalty
      let bestMask = 0;
      let bestScore = Infinity;
      let bestMatrix = null;

      for (let m = 0; m < 8; m += 1) {
        const candidate = base.map((row) => new Uint8Array(row));
        for (let r = 0; r < size; r += 1) {
          for (let c = 0; c < size; c += 1) {
            if (!isFunc[r][c] && applyMaskFormula(m, r, c)) {
              candidate[r][c] ^= 1;
            }
          }
        }

        const fBits = encodeFormatBits(m);
        for (let i = 0; i < 15; i += 1) {
          const bit = (fBits >> i) & 1;
          // Top-left vertical + bottom-left
          if (i < 6) candidate[i][8] = bit;
          else if (i < 8) candidate[i + 1][8] = bit;
          else candidate[size - 15 + i][8] = bit;

          // Top-right + top-left horizontal
          if (i < 8) candidate[8][size - 1 - i] = bit;
          else if (i < 9) candidate[8][15 - i] = bit;
          else candidate[8][14 - i] = bit;
        }

        const sc = scorePenalty(candidate, size);
        if (sc < bestScore) {
          bestScore = sc;
          bestMask = m;
          bestMatrix = candidate;
        }
      }

      return { version, size, mask: bestMask, matrix: bestMatrix };
    }

    function toSvg(text, pxSize) {
      const qr = generateMatrix(text);
      const quiet = 4;
      const total = qr.size + quiet * 2;
      const dim = pxSize || 230;
      const paths = [];
      for (let r = 0; r < qr.size; r += 1) {
        for (let c = 0; c < qr.size; c += 1) {
          if (qr.matrix[r][c]) {
            paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${dim}" height="${dim}" shape-rendering="crispEdges" role="img" aria-label="QR Kod"><rect width="${total}" height="${total}" fill="#FFFFFF"/><path d="${paths.join('')}" fill="#0F2A4A"/></svg>`;
    }

    return Object.freeze({ generateMatrix, toSvg });
  })();

  /* ========================================================================
     6 ADET TAMAMEN KODLA ÜRETİLEN VEKTÖREL MÜHENDİSLİK PAFTASI (DIŞ RESİM YOK)
     ======================================================================== */
  const PAFTA_CATALOG = Object.freeze([
    {
      id: 'pafta-1',
      code: 'PAFTA 1',
      title: 'Pilot Otopark Ölçekli Mekânsal Yerleşim Planı',
      discipline: 'Şehir ve Bölge Planlama • Canlı Senkron',
      summary: '52.00 m × 16.00 m (~832 m²), 32 cep, 2 engelli cebi, 6.00 m tek yönlü koridor, kuzey oku ve ölçek çubuğu.'
    },
    {
      id: 'pafta-2',
      code: 'PAFTA 2',
      title: 'Kampüs Entegrasyon ve Erişilebilirlik Haritası',
      discipline: 'Kentsel Erişilebilirlik',
      summary: 'Erdoğan Akdağ Kampüsü, Atatürk Yolu ring hattı, 15–40 m yaya aksları, engelsiz rampa ve ön yönlendirme totemi.'
    },
    {
      id: 'pafta-3',
      code: 'PAFTA 3',
      title: 'Sensör Montaj Kesiti & Kablo Altyapı Planı',
      discipline: 'Elektrik-Elektronik Mühendisliği',
      summary: '2.20 m üst montaj kesiti, HC-SR04 algılama konisi, maket/saha eşik ölçeklemesi ve 4× ESP32 5V/2A besleme hattı.'
    },
    {
      id: 'pafta-4',
      code: 'PAFTA 4',
      title: '4 Katmanlı Sistem Mimarisi ve Veri Akış Diyagramı',
      discipline: 'Sistem Mühendisliği',
      summary: 'Mekânsal → Algılama/Donanım → Veri/İş Mantığı → Kullanıcı Arayüzü katmanları ve uçtan uca JSON veri akışı.'
    },
    {
      id: 'pafta-5',
      code: 'PAFTA 5',
      title: 'İlişkisel Veri Tabanı (ER) ve Algoritma Akış Şeması',
      discipline: 'Bilgisayar Mühendisliği • Veri & Algoritma',
      summary: 'otoparklar, park_cepleri, sensor_dugumleri, rezervasyonlar ER şeması (PK/FK) ve ağırlıklı maliyet puanlama akışı.'
    },
    {
      id: 'pafta-6',
      code: 'PAFTA 6',
      title: 'Wokwi IoT Devre Şeması ve Test Doğrulama Matrisi',
      discipline: 'Gömülü Sistemler & Doğrulama',
      summary: 'ESP32 + HC-SR04 + 220 Ω + Kırmızı/Yeşil LED pin bağlantı diyagramı ve TS-01..TS-04 test doğrulama tablosu.'
    }
  ]);

  function escSvg(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function wrapPaftaBoard(paftaMeta, bodySvg, extraBadge) {
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 760" class="pafta-svg" role="img" aria-label="${escSvg(paftaMeta.code + ' — ' + paftaMeta.title)}">
        <defs>
          <pattern id="cad-grid-${paftaMeta.id}" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#E8EEF5" stroke-width="0.8"/>
          </pattern>
        </defs>
        <!-- Beyaz Pafta Kağıdı ve Dış Çerçeve -->
        <rect x="0" y="0" width="1120" height="760" fill="#FFFFFF" />
        <rect x="14" y="14" width="1092" height="732" fill="url(#cad-grid-${paftaMeta.id})" stroke="#0F2A4A" stroke-width="2.2" rx="4" />

        <!-- Üst Kurumsal Başlık Bandı -->
        <rect x="14" y="14" width="1092" height="64" fill="#0F2A4A" rx="3" />
        <rect x="28" y="28" width="96" height="34" rx="5" fill="#0284C7" />
        <text x="76" y="50" text-anchor="middle" fill="#FFFFFF" font-size="14" font-weight="800" font-family="sans-serif">${escSvg(paftaMeta.code)}</text>
        <text x="140" y="42" fill="#FFFFFF" font-size="18" font-weight="800" font-family="sans-serif">${escSvg(paftaMeta.title)}</text>
        <text x="140" y="62" fill="#BAE6FD" font-size="11.5" font-weight="600" font-family="sans-serif">Yozgat Bozok Üniversitesi – Erdoğan Akdağ Kampüsü  |  M.M.F. Pilot Akıllı Otopark ve Dinamik Yönlendirme Sistemi</text>
        <rect x="910" y="30" width="180" height="30" rx="15" fill="rgba(255,255,255,0.13)" stroke="#60A5FA" stroke-width="1" />
        <text x="1000" y="49" text-anchor="middle" fill="#E0F2FE" font-size="11" font-weight="700" font-family="sans-serif">${escSvg(extraBadge || paftaMeta.discipline)}</text>

        <!-- Pafta İçerik Alanı (y: 88 .. 674) -->
        ${bodySvg}

        <!-- Alt Kurumsal Antet & Ekip Bandı -->
        <rect x="14" y="684" width="1092" height="62" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.2" />
        <line x1="14" y1="684" x2="1106" y2="684" stroke="#0F2A4A" stroke-width="1.8" />
        <text x="30" y="704" fill="#0F2A4A" font-size="11" font-weight="800" font-family="sans-serif">PROJE EKİBİ:</text>
        <text x="122" y="704" fill="#1E293B" font-size="11" font-weight="600" font-family="sans-serif">Hamza Yeşilyurt (16008124062 · Bilgisayar Müh.)   •   Mehmet Demirtaş (16008124061 · Bilgisayar Müh.)</text>
        <text x="122" y="724" fill="#1E293B" font-size="11" font-weight="600" font-family="sans-serif">Büşra Meral (16006124008 · Elektrik-Elektronik Müh.)   •   Ayça Çakır (16005124014 · Şehir ve Bölge Planlama)</text>
        <text x="1088" y="707" text-anchor="end" fill="#0F2A4A" font-size="11" font-weight="800" font-family="monospace">YOBÜ M.M.F. · 32 CEP</text>
        <text x="1088" y="725" text-anchor="end" fill="#64748B" font-size="10" font-weight="600" font-family="sans-serif">Temassız HC-SR04 Ultrasonik Mimari</text>
      </svg>
    `;
  }

  function renderPaftaSvg(paftaId, context) {
    const ctx = context || {};
    const spots = ctx.spots || createInitialSpots();
    const metrics = ctx.metrics || {
      total: 32, occupied: 21, free: 11, reserved: 0, disabledFree: 1,
      topRowFree: 6, bottomRowFree: 5, occupancyFormatted: '65.6'
    };
    const testResults = ctx.testResults || {};
    const meta = PAFTA_CATALOG.find((p) => p.id === paftaId) || PAFTA_CATALOG[0];

    /* --- PAFTA 1: ÖLÇEKLİ MEKÂNSAL YERLEŞİM PLANI (CANLI SENKRON) --- */
    if (paftaId === 'pafta-1') {
      const bayTopRects = [];
      let curX = 112;
      const topSpots = spots.filter((s) => s.row === 'UST');
      for (const s of topSpots) {
        const w = s.type === 'ENGELLI' ? 68 : 50;
        const fill = s.status === 'BOS' ? '#DCFCE7' : s.status === 'DOLU' ? '#FEE2E2' : '#FEF3C7';
        const stroke = s.type === 'ENGELLI' ? '#2563EB' : s.status === 'BOS' ? '#16A34A' : s.status === 'DOLU' ? '#DC2626' : '#D97706';
        const dotFill = s.status === 'BOS' ? '#16A34A' : s.status === 'DOLU' ? '#DC2626' : '#D97706';
        bayTopRects.push(`
          <rect x="${curX}" y="226" width="${w - 4}" height="104" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${s.type === 'ENGELLI' ? 2.4 : 1.5}" />
          <text x="${curX + (w - 4) / 2}" y="246" text-anchor="middle" fill="#0F2A4A" font-size="11" font-weight="800" font-family="sans-serif">${s.id}</text>
          ${s.type === 'ENGELLI' ? `<text x="${curX + (w - 4) / 2}" y="264" text-anchor="middle" fill="#1D4ED8" font-size="10" font-weight="800" font-family="sans-serif">ENGELLİ</text>` : ''}
          <circle cx="${curX + (w - 4) / 2}" cy="292" r="7" fill="${dotFill}" />
          <text x="${curX + (w - 4) / 2}" y="320" text-anchor="middle" fill="#334155" font-size="9.5" font-weight="700" font-family="sans-serif">${s.status === 'BOS' ? 'BOŞ' : s.status}</text>
        `);
        curX += w;
      }

      const bayBottomRects = [];
      let curXb = 132;
      const bottomSpots = spots.filter((s) => s.row === 'ALT');
      for (const s of bottomSpots) {
        const w = 51;
        const fill = s.status === 'BOS' ? '#DCFCE7' : s.status === 'DOLU' ? '#FEE2E2' : '#FEF3C7';
        const stroke = s.status === 'BOS' ? '#16A34A' : s.status === 'DOLU' ? '#DC2626' : '#D97706';
        const dotFill = s.status === 'BOS' ? '#16A34A' : s.status === 'DOLU' ? '#DC2626' : '#D97706';
        bayBottomRects.push(`
          <rect x="${curXb}" y="444" width="${w - 4}" height="104" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.5" />
          <text x="${curXb + (w - 4) / 2}" y="464" text-anchor="middle" fill="#0F2A4A" font-size="11" font-weight="800" font-family="sans-serif">${s.id}</text>
          <circle cx="${curXb + (w - 4) / 2}" cy="498" r="7" fill="${dotFill}" />
          <text x="${curXb + (w - 4) / 2}" y="538" text-anchor="middle" fill="#334155" font-size="9.5" font-weight="700" font-family="sans-serif">${s.status === 'BOS' ? 'BOŞ' : s.status}</text>
        `);
        curXb += w;
      }

      const body = `
        <!-- Ölçülendirme Üst Çizgisi: 52.00 m -->
        <line x1="88" y1="100" x2="1012" y2="100" stroke="#0F2A4A" stroke-width="1.3" />
        <line x1="88" y1="94" x2="88" y2="106" stroke="#0F2A4A" stroke-width="1.5" />
        <line x1="1012" y1="94" x2="1012" y2="106" stroke="#0F2A4A" stroke-width="1.5" />
        <rect x="492" y="90" width="116" height="20" rx="4" fill="#FFFFFF" stroke="#0F2A4A" />
        <text x="550" y="104" text-anchor="middle" fill="#0F2A4A" font-size="11" font-weight="800" font-family="monospace">52.00 m (~832 m²)</text>

        <!-- Dikey 16.00 m Ölçülendirme -->
        <line x1="56" y1="226" x2="56" y2="548" stroke="#0F2A4A" stroke-width="1.3" />
        <line x1="50" y1="226" x2="62" y2="226" stroke="#0F2A4A" stroke-width="1.5" />
        <line x1="50" y1="330" x2="62" y2="330" stroke="#0F2A4A" stroke-width="1.3" />
        <line x1="50" y1="444" x2="62" y2="444" stroke="#0F2A4A" stroke-width="1.3" />
        <line x1="50" y1="548" x2="62" y2="548" stroke="#0F2A4A" stroke-width="1.5" />
        <text x="48" y="282" text-anchor="end" fill="#475569" font-size="10" font-weight="700" font-family="monospace">5.0m</text>
        <text x="48" y="391" text-anchor="end" fill="#0F2A4A" font-size="10" font-weight="800" font-family="monospace">6.0m</text>
        <text x="48" y="500" text-anchor="end" fill="#475569" font-size="10" font-weight="700" font-family="monospace">5.0m</text>

        <!-- Fakülte Binası & Ana Giriş -->
        <rect x="88" y="118" width="924" height="58" rx="4" fill="#E2E8F0" stroke="#0F2A4A" stroke-width="2" />
        <text x="550" y="146" text-anchor="middle" fill="#0F2A4A" font-size="15" font-weight="800" font-family="sans-serif">MÜHENDİSLİK-MİMARLIK FAKÜLTESİ BİNASI</text>
        <rect x="478" y="156" width="144" height="22" rx="4" fill="#0284C7" />
        <text x="550" y="171" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="800" font-family="sans-serif">ANA GİRİŞ ▼</text>

        <!-- Yaya Bağlantı Yolu -->
        <rect x="88" y="182" width="924" height="26" fill="#FEF9C3" stroke="#CA8A04" stroke-dasharray="6 4" />
        <text x="550" y="199" text-anchor="middle" fill="#713F12" font-size="11" font-weight="800" font-family="sans-serif">YAYA BAĞLANTI YOLU (KESİNTİSİZ ERİŞİM AKSI)</text>

        <!-- Node Etiketleri Üst -->
        <text x="330" y="220" text-anchor="middle" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">ESP32 NODE-1 (P-01 – P-08)</text>
        <text x="748" y="220" text-anchor="middle" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">ESP32 NODE-2 (P-09 – P-16)</text>
        ${bayTopRects.join('')}

        <!-- Orta 6.00 m Tek Yönlü Koridor -->
        <rect x="88" y="340" width="924" height="94" fill="#334155" stroke="#1E293B" stroke-width="1.8" />
        <line x1="190" y1="387" x2="910" y2="387" stroke="#94A3B8" stroke-width="2" stroke-dasharray="14 10" />
        <rect x="94" y="348" width="96" height="78" rx="4" fill="#1E293B" stroke="#FACC15" stroke-dasharray="4 3" />
        <text x="142" y="376" text-anchor="middle" fill="#4ADE80" font-size="11" font-weight="800" font-family="sans-serif">ARAÇ GİRİŞİ</text>
        <text x="142" y="395" text-anchor="middle" fill="#E2E8F0" font-size="9.5" font-weight="700" font-family="sans-serif">Bariyer + LED</text>
        <text x="142" y="411" text-anchor="middle" fill="#4ADE80" font-size="10" font-weight="800" font-family="monospace">BOŞ: ${metrics.free}</text>

        <rect x="912" y="348" width="94" height="78" rx="4" fill="#1E293B" stroke="#38BDF8" stroke-dasharray="4 3" />
        <text x="959" y="382" text-anchor="middle" fill="#38BDF8" font-size="11" font-weight="800" font-family="sans-serif">ARAÇ ÇIKIŞI</text>
        <text x="959" y="404" text-anchor="middle" fill="#BAE6FD" font-size="16" font-weight="800" font-family="sans-serif">→</text>

        <rect x="385" y="372" width="330" height="30" rx="15" fill="#0F172A" stroke="#64748B" />
        <text x="550" y="391" text-anchor="middle" fill="#F8FAFC" font-size="11.5" font-weight="800" font-family="sans-serif">→   TEK YÖNLÜ SİRKÜLASYON AKIŞI (6.00 m)   →</text>

        <!-- Alt Sıra Cepleri -->
        ${bayBottomRects.join('')}
        <text x="336" y="564" text-anchor="middle" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">ESP32 NODE-3 (P-17 – P-24)</text>
        <text x="744" y="564" text-anchor="middle" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">ESP32 NODE-4 (P-25 – P-32)</text>

        <!-- Kampüs İçi Ring Yolu -->
        <rect x="88" y="576" width="924" height="34" rx="4" fill="#475569" />
        <text x="550" y="598" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="sans-serif">KAMPÜS İÇİ RİNG YOLU (ATATÜRK YOLU)</text>

        <!-- Ölçek Çubuğu, Canlı Özet ve Kuzey Oku -->
        <g transform="translate(88, 624)">
          <text x="0" y="14" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="sans-serif">ÖLÇEK</text>
          <rect x="52" y="4" width="44" height="10" fill="#0F2A4A" stroke="#0F2A4A" />
          <rect x="96" y="4" width="44" height="10" fill="#FFFFFF" stroke="#0F2A4A" />
          <rect x="140" y="4" width="88" height="10" fill="#0F2A4A" stroke="#0F2A4A" />
          <text x="52" y="28" fill="#475569" font-size="10" font-weight="700" font-family="monospace">0</text>
          <text x="96" y="28" text-anchor="middle" fill="#475569" font-size="10" font-weight="700" font-family="monospace">5</text>
          <text x="140" y="28" text-anchor="middle" fill="#475569" font-size="10" font-weight="700" font-family="monospace">10</text>
          <text x="228" y="28" text-anchor="end" fill="#475569" font-size="10" font-weight="700" font-family="monospace">20 m</text>
        </g>

        <rect x="366" y="622" width="470" height="44" rx="8" fill="#F8FAFC" stroke="#CBD5E1" />
        <text x="601" y="641" text-anchor="middle" fill="#0F2A4A" font-size="11.5" font-weight="800" font-family="monospace">TOPLAM: ${metrics.total}  |  DOLU: ${metrics.occupied}  |  BOŞ: ${metrics.free}  |  ENGELLİ BOŞ: ${metrics.disabledFree}  |  %${metrics.occupancyFormatted}</text>
        <text x="601" y="658" text-anchor="middle" fill="#475569" font-size="10" font-weight="600" font-family="sans-serif">30 Standart (2.50×5.00 m)  •  2 Engelli (3.50×5.00 m)  •  4× ESP32  •  32× HC-SR04</text>

        <g transform="translate(966, 616)">
          <text x="22" y="12" text-anchor="middle" fill="#0F2A4A" font-size="12" font-weight="800" font-family="sans-serif">K</text>
          <polygon points="22,16 32,52 22,44" fill="#0F2A4A" />
          <polygon points="22,16 12,52 22,44" fill="#CBD5E1" stroke="#0F2A4A" stroke-width="1.2" />
        </g>
      `;
      return wrapPaftaBoard(meta, body, `CANLI · %${metrics.occupancyFormatted} DOLU`);
    }

    /* --- PAFTA 2: KAMPÜS ENTEGRASYON VE ERİŞİLEBİLİRLİK HARİTASI --- */
    if (paftaId === 'pafta-2') {
      const body = `
        <!-- Kampüs Yeşil Alan Zemini -->
        <rect x="34" y="96" width="1052" height="572" rx="8" fill="#F0FDF4" stroke="#BBF7D0" stroke-width="1.5" />

        <!-- Mesafe İzokron Halkaları (Ana Giriş Merkezli: 15 m, 25 m, 40 m) -->
        <circle cx="560" cy="224" r="105" fill="rgba(16,185,129,0.10)" stroke="#059669" stroke-width="1.5" stroke-dasharray="6 4" />
        <circle cx="560" cy="224" r="185" fill="rgba(2,132,199,0.07)" stroke="#0284C7" stroke-width="1.5" stroke-dasharray="6 4" />
        <circle cx="560" cy="224" r="275" fill="rgba(37,99,235,0.04)" stroke="#64748B" stroke-width="1.2" stroke-dasharray="5 5" />

        <text x="662" y="210" fill="#065F46" font-size="11" font-weight="800" font-family="monospace">15 m (~12 sn)</text>
        <text x="742" y="210" fill="#0369A1" font-size="11" font-weight="800" font-family="monospace">25 m (~20 sn)</text>
        <text x="832" y="210" fill="#475569" font-size="11" font-weight="800" font-family="monospace">40 m (~32 sn)</text>

        <!-- M.M.F. Binası & Çevre Kampüs Yapıları -->
        <rect x="290" y="114" width="540" height="106" rx="8" fill="#E2E8F0" stroke="#0F2A4A" stroke-width="2.4" />
        <text x="560" y="158" text-anchor="middle" fill="#0F2A4A" font-size="17" font-weight="800" font-family="sans-serif">MÜHENDİSLİK-MİMARLIK FAKÜLTESİ (M.M.F.)</text>
        <text x="560" y="180" text-anchor="middle" fill="#475569" font-size="11.5" font-weight="600" font-family="sans-serif">Derslikler • Laboratuvarlar • Dekanlık Bloğu</text>
        <rect x="490" y="200" width="140" height="26" rx="5" fill="#059669" />
        <text x="560" y="217" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="sans-serif">ANA GİRİŞ KAPISI</text>

        <!-- Yan Kampüs Peyzaj ve Avlu Etiketleri -->
        <rect x="54" y="128" width="196" height="90" rx="8" fill="#DCFCE7" stroke="#86EFAC" />
        <text x="152" y="168" text-anchor="middle" fill="#166534" font-size="12" font-weight="800" font-family="sans-serif">KAMPÜS PEYZAJ ALANI</text>
        <text x="152" y="188" text-anchor="middle" fill="#15803D" font-size="10.5" font-family="sans-serif">Yaya Dinlenme &amp; Ağaçlandırma</text>

        <rect x="870" y="128" width="196" height="90" rx="8" fill="#EFF6FF" stroke="#BFDBFE" />
        <text x="968" y="168" text-anchor="middle" fill="#1E3A8A" font-size="12" font-weight="800" font-family="sans-serif">KAMPÜS MERKEZ AKSI</text>
        <text x="968" y="188" text-anchor="middle" fill="#1D4ED8" font-size="10.5" font-family="sans-serif">Rektörlük &amp; Kütüphane Yönü →</text>

        <!-- Yaya Bağlantı Yolu -->
        <rect x="230" y="246" width="660" height="30" rx="4" fill="#FEF9C3" stroke="#CA8A04" stroke-width="1.5" />
        <text x="560" y="265" text-anchor="middle" fill="#713F12" font-size="11.5" font-weight="800" font-family="sans-serif">KESİNTİSİZ YAYA BAĞLANTI YOLU VE ENGELSİZ ERİŞİM BANDI</text>

        <!-- Pilot Otopark Alanı -->
        <rect x="230" y="286" width="660" height="196" rx="6" fill="#FFFFFF" stroke="#0F2A4A" stroke-width="2.4" />
        <!-- Engelli Bölgesi P-01 / P-02 -->
        <rect x="242" y="296" width="108" height="60" rx="5" fill="#DBEAFE" stroke="#2563EB" stroke-width="2.4" />
        <text x="296" y="321" text-anchor="middle" fill="#1E40AF" font-size="11.5" font-weight="800" font-family="sans-serif">P-01 • P-02</text>
        <text x="296" y="339" text-anchor="middle" fill="#1D4ED8" font-size="9.5" font-weight="700" font-family="sans-serif">ENGELLİ (3.5×5 m)</text>

        <!-- Standart Üst Cepler -->
        <rect x="358" y="296" width="520" height="60" rx="5" fill="#F1F5F9" stroke="#94A3B8" />
        <text x="618" y="331" text-anchor="middle" fill="#334155" font-size="12" font-weight="700" font-family="sans-serif">ÜST SIRA STANDART CEPLER (P-03 .. P-16) — Ana Girişe 4–21 m</text>

        <!-- Tek Yönlü Koridor -->
        <rect x="236" y="366" width="648" height="44" fill="#334155" />
        <text x="560" y="393" text-anchor="middle" fill="#FACC15" font-size="12" font-weight="800" font-family="sans-serif">ARAÇ GİRİŞİ  →  6.00 m TEK YÖNLÜ SİRKÜLASYON  →  ARAÇ ÇIKIŞI</text>

        <!-- Alt Sıra Cepler -->
        <rect x="242" y="420" width="636" height="52" rx="5" fill="#F1F5F9" stroke="#94A3B8" />
        <text x="560" y="450" text-anchor="middle" fill="#334155" font-size="12" font-weight="700" font-family="sans-serif">ALT SIRA STANDART CEPLER (P-17 .. P-32) — Ana Girişe 16–34 m</text>

        <!-- Engelsiz Rampa ve Yaya Geçidi Aksları -->
        <path d="M 296 296 L 296 260 L 560 260 L 560 226" fill="none" stroke="#2563EB" stroke-width="4" stroke-dasharray="8 4" />
        <rect x="252" y="268" width="120" height="20" rx="10" fill="#2563EB" />
        <text x="312" y="281" text-anchor="middle" fill="#FFFFFF" font-size="9.5" font-weight="800" font-family="sans-serif">Engelsiz Rampa (%5)</text>

        <path d="M 560 420 L 560 226" fill="none" stroke="#059669" stroke-width="3.5" stroke-dasharray="5 5" />
        <circle cx="560" cy="260" r="6" fill="#059669" />

        <!-- Atatürk Yolu Ring Hattı -->
        <path d="M 34 550 Q 560 520 1086 550 L 1086 606 Q 560 576 34 606 Z" fill="#475569" stroke="#1E293B" stroke-width="2" />
        <path d="M 44 578 Q 560 548 1076 578" fill="none" stroke="#F8FAFC" stroke-width="2" stroke-dasharray="16 12" />
        <text x="560" y="571" text-anchor="middle" fill="#FFFFFF" font-size="13" font-weight="800" font-family="sans-serif">KAMPÜS İÇİ RİNG YOLU (ATATÜRK YOLU) — ÇİFT YÖNLÜ ERİŞİM</text>

        <!-- Giriş ve Çıkış Bağlantı Kolları -->
        <path d="M 162 552 L 162 388 L 236 388" fill="none" stroke="#16A34A" stroke-width="5" />
        <path d="M 884 388 L 958 388 L 958 552" fill="none" stroke="#0284C7" stroke-width="5" />

        <!-- Ön Yönlendirme Totemi -->
        <rect x="52" y="346" width="144" height="84" rx="8" fill="#0A1728" stroke="#38BDF8" stroke-width="2" />
        <text x="124" y="368" text-anchor="middle" fill="#93C5FD" font-size="10" font-weight="800" font-family="sans-serif">ÖN YÖNLENDİRME TOTEMİ</text>
        <text x="124" y="390" text-anchor="middle" fill="#4ADE80" font-size="14" font-weight="800" font-family="monospace">BOŞ CEP: ${metrics.free}</text>
        <text x="124" y="410" text-anchor="middle" fill="#60A5FA" font-size="11" font-weight="700" font-family="monospace">ENGELLİ BOŞ: ${metrics.disabledFree}</text>
        <text x="124" y="424" text-anchor="middle" fill="#94A3B8" font-size="8.5" font-family="sans-serif">Atatürk Yolu Giriş Kavşağı</text>

        <!-- Ring Durağı ve Özet -->
        <rect x="44" y="618" width="1032" height="40" rx="6" fill="#FFFFFF" stroke="#CBD5E1" />
        <text x="64" y="642" fill="#0F2A4A" font-size="11.5" font-weight="700" font-family="sans-serif">
          Kentsel Planlama İlkeleri:  • Araç/yaya çakışmasını azaltan tek yönlü 6.00 m akış  • %5 eğimli engelsiz rampa  • 15–40 m yürüme eşiği  • Kampüs ring hattı entegrasyonu
        </text>
      `;
      return wrapPaftaBoard(meta, body, 'ERİŞİLEBİLİRLİK PLANI');
    }

    /* --- PAFTA 3: SENSÖR MONTAJ KESİTİ & KABLO ALTYAPI PLANI --- */
    if (paftaId === 'pafta-3') {
      const body = `
        <!-- Sol Panel: 2.20 m Üst Montaj Kesiti -->
        <rect x="34" y="96" width="526" height="568" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
        <rect x="34" y="96" width="526" height="36" rx="8" fill="#EFF6FF" />
        <text x="52" y="119" fill="#0F2A4A" font-size="13.5" font-weight="800" font-family="sans-serif">1. SAHA ÜST MONTAJ KESİTİ (2.20 m DİREK BANDI)</text>

        <!-- Çizim Sahnesi -->
        <rect x="52" y="148" width="490" height="328" rx="6" fill="#0B1526" />
        <!-- Montaj Direği & Kol -->
        <rect x="78" y="172" width="14" height="272" fill="#64748B" />
        <rect x="78" y="172" width="235" height="12" fill="#94A3B8" />
        <!-- HC-SR04 Ünite -->
        <rect x="266" y="184" width="66" height="26" rx="4" fill="#2563EB" stroke="#93C5FD" stroke-width="1.5" />
        <text x="299" y="201" text-anchor="middle" fill="#FFFFFF" font-size="10" font-weight="800" font-family="monospace">HC-SR04</text>

        <!-- 15 Derece Algılama Konisi -->
        <polygon points="299,210 222,312 376,312" fill="rgba(56,189,248,0.22)" stroke="#38BDF8" stroke-width="1.5" stroke-dasharray="6 4" />
        <text x="299" y="260" text-anchor="middle" fill="#BAE6FD" font-size="11" font-weight="800" font-family="monospace">~70 cm (DOLU)</text>
        <text x="299" y="276" text-anchor="middle" fill="#93C5FD" font-size="9.5" font-family="sans-serif">15° Ultrasonik Koni</text>

        <!-- Araç Kesiti (1.50 m yükseklik) -->
        <path d="M 196 342 L 222 312 L 372 312 L 396 342 L 420 348 L 420 412 L 176 412 L 176 348 Z" fill="#EF4444" opacity="0.88" stroke="#FCA5A5" stroke-width="1.5" />
        <circle cx="228" cy="414" r="22" fill="#0F172A" stroke="#CBD5E1" stroke-width="3" />
        <circle cx="368" cy="414" r="22" fill="#0F172A" stroke="#CBD5E1" stroke-width="3" />
        <text x="298" y="382" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="sans-serif">Binek Araç (~1.50 m)</text>

        <!-- Zemin -->
        <rect x="52" y="438" width="490" height="38" fill="#1E293B" />
        <text x="297" y="461" text-anchor="middle" fill="#94A3B8" font-size="11" font-weight="700" font-family="sans-serif">OTOPARK ZEMİNİ (BOŞ MESAFE = 220 cm)</text>

        <!-- Yükseklik Ölçü Çizgisi: 2.20 m -->
        <line x1="472" y1="184" x2="472" y2="438" stroke="#4ADE80" stroke-width="1.8" />
        <line x1="464" y1="184" x2="480" y2="184" stroke="#4ADE80" stroke-width="1.8" />
        <line x1="464" y1="438" x2="480" y2="438" stroke="#4ADE80" stroke-width="1.8" />
        <rect x="442" y="294" width="66" height="24" rx="4" fill="#0F2A4A" stroke="#4ADE80" />
        <text x="475" y="310" text-anchor="middle" fill="#4ADE80" font-size="11" font-weight="800" font-family="monospace">2.20 m</text>

        <!-- Ölçek Kıyaslama Tablosu -->
        <rect x="52" y="490" width="490" height="156" rx="6" fill="#F8FAFC" stroke="#CBD5E1" />
        <text x="68" y="512" fill="#0F2A4A" font-size="12" font-weight="800" font-family="sans-serif">Wokwi Prototip ↔ Gerçek Saha Eşik Ölçeklemesi</text>
        <line x1="52" y1="522" x2="542" y2="522" stroke="#CBD5E1" />
        <text x="68" y="544" fill="#1E293B" font-size="11" font-weight="700" font-family="sans-serif">• Wokwi Maket Bandı:</text>
        <text x="220" y="544" fill="#334155" font-size="11" font-family="monospace">&lt;10 cm DOLU | 10–15 cm Histerezis | &gt;15 cm BOŞ</text>
        <text x="68" y="568" fill="#1E293B" font-size="11" font-weight="700" font-family="sans-serif">• Gerçek Saha (2.20 m):</text>
        <text x="220" y="568" fill="#334155" font-size="11" font-family="monospace">&lt;120 cm DOLU | 120–160 cm Histerezis | &gt;160 cm BOŞ</text>
        <text x="68" y="592" fill="#1E293B" font-size="11" font-weight="700" font-family="sans-serif">• Gürültü/Yankı Filtresi:</text>
        <text x="220" y="592" fill="#7C3AED" font-size="11" font-weight="700" font-family="monospace">mesafe ≤ 0.0 cm → Reddedilir, paket gönderilmez</text>
        <text x="68" y="622" fill="#475569" font-size="10.5" font-family="sans-serif">Kişisel veri gizliliği için yalnızca temassız ultrasonik mesafe algılama kullanılır.</text>

        <!-- Sağ Panel: Kablo Altyapı ve 5V/2A Besleme Topolojisi -->
        <rect x="576" y="96" width="510" height="568" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
        <rect x="576" y="96" width="510" height="36" rx="8" fill="#FEF3C7" />
        <text x="594" y="119" fill="#92400E" font-size="13.5" font-weight="800" font-family="sans-serif">2. 4× ESP32 KABLO ALTYAPISI VE GÜÇ BÜTÇESİ</text>

        <!-- Merkez Kampüs Wi-Fi ve Dağıtım Kutusu -->
        <rect x="698" y="152" width="266" height="54" rx="8" fill="#0F2A4A" />
        <text x="831" y="175" text-anchor="middle" fill="#FFFFFF" font-size="12.5" font-weight="800" font-family="sans-serif">KAMPÜS WI-FI ERİŞİM NOKTASI</text>
        <text x="831" y="195" text-anchor="middle" fill="#93C5FD" font-size="10.5" font-family="monospace">YOBU-KAMPUS-IOT • HTTP POST (JSON)</text>

        <!-- 4 Node Kutuları ve Hatları -->
        ${[
          { id: 'NODE-1', range: 'P-01 – P-08 (Üst Sol)', x: 600, y: 248, ma: 270 },
          { id: 'NODE-2', range: 'P-09 – P-16 (Üst Sağ)', x: 850, y: 248, ma: 280 },
          { id: 'NODE-3', range: 'P-17 – P-24 (Alt Sol)', x: 600, y: 382, ma: 265 },
          { id: 'NODE-4', range: 'P-25 – P-32 (Alt Sağ)', x: 850, y: 382, ma: 285 }
        ]
          .map(
            (n) => `
            <line x1="831" y1="206" x2="${n.x + 106}" y2="${n.y}" stroke="#2563EB" stroke-width="2" stroke-dasharray="5 3" />
            <rect x="${n.x}" y="${n.y}" width="212" height="104" rx="8" fill="#F8FAFC" stroke="#0F2A4A" stroke-width="1.8" />
            <rect x="${n.x}" y="${n.y}" width="212" height="26" rx="7" fill="#183C66" />
            <text x="${n.x + 106}" y="${n.y + 17}" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="monospace">${n.id} · ESP32</text>
            <text x="${n.x + 12}" y="${n.y + 44}" fill="#0F2A4A" font-size="10.5" font-weight="700" font-family="sans-serif">Cepler: ${n.range}</text>
            <text x="${n.x + 12}" y="${n.y + 62}" fill="#475569" font-size="10" font-family="sans-serif">8× HC-SR04 + 8× Çift LED (220 Ω)</text>
            <line x1="${n.x + 12}" y1="${n.y + 73}" x2="${n.x + 198}" y2="${n.y + 73}" stroke="#DC2626" stroke-width="2" stroke-dasharray="6 3" />
            <text x="${n.x + 12}" y="${n.y + 92}" fill="#DC2626" font-size="10" font-weight="700" font-family="monospace">5V/2A Kaynak • Yük ~${n.ma} mA</text>
          `
          )
          .join('')}

        <!-- Güç Bütçesi Özeti -->
        <rect x="600" y="510" width="462" height="136" rx="8" fill="#F0FDF4" stroke="#86EFAC" stroke-width="1.5" />
        <text x="618" y="534" fill="#166534" font-size="12.5" font-weight="800" font-family="sans-serif">Elektriksel Güç Bütçesi ve Güvenlik Marjı</text>
        <text x="618" y="558" fill="#1E293B" font-size="11" font-family="sans-serif">• Düğüm başı nominal tüketim: <tspan font-weight="800">~250–300 mA</tspan> (ESP32 + 8× HC-SR04 + 8× LED)</text>
        <text x="618" y="580" fill="#1E293B" font-size="11" font-family="sans-serif">• Her düğüm için regüle kaynak: <tspan font-weight="800">5V / 2A (2000 mA)</tspan> — <tspan font-weight="800" fill="#15803D">%86 güvenlik marjı</tspan></text>
        <text x="618" y="602" fill="#1E293B" font-size="11" font-family="sans-serif">• Toplam sistem yükü (4 düğüm): <tspan font-weight="800">~1.10 A (~5.5 W)</tspan> düşük enerjili mimari</text>
        <text x="618" y="626" fill="#475569" font-size="10.5" font-family="sans-serif">Kırmızı kesikli hat: 5V DC besleme  |  Mavi kesikli hat: Wi-Fi / HC-SR04 sinyal hattı</text>
      `;
      return wrapPaftaBoard(meta, body, 'DONANIM & KESİT');
    }

    /* --- PAFTA 4: 4 KATMANLI SİSTEM MİMARİSİ VE VERİ AKIŞ DİYAGRAMI --- */
    if (paftaId === 'pafta-4') {
      const layerCards = [
        { num: 'KATMAN 1', title: 'Mekânsal Planlama', color: '#0F2A4A', x: 40, items: ['52.00 m × 16.00 m (~832 m²)', '30 Standart + 2 Engelli Cep', '6.00 m Tek Yönlü Koridor', 'Yaya Bağlantı & Ring Yolu'] },
        { num: 'KATMAN 2', title: 'Donanım / Algılama', color: '#1D4ED8', x: 302, items: ['4× ESP32 Sensor Node', '32× HC-SR04 Ultrasonik', '32× Kırmızı/Yeşil LED + 220 Ω', '5V/2A Besleme & Kampüs Wi-Fi'] },
        { num: 'KATMAN 3', title: 'Veri ve İş Mantığı', color: '#059669', x: 564, items: ['Tek Doğru Kaynak (32 Cep)', 'Gürültü (≤0 cm) & Histerezis', 'Maliyet = Sürüş×0.4+Yürüme×0.6', '15 dk Rezervasyon & İhlal Aktarım'] },
        { num: 'KATMAN 4', title: 'Kullanıcı Arayüzü', color: '#D97706', x: 826, items: ['LED Akıllı Giriş Tabelası', 'Canlı 2D Kroki & Sürüş/Yaya Rota', 'Yönetici KPI, SQL & JSON Log', 'Wokwi Simülatörü & 6 Pafta'] }
      ];

      const flowNodes = [
        { t: 'HC-SR04', s: 'Mesafe (cm)', x: 48 },
        { t: 'ESP32 Node', s: 'Filtre + Histerezis', x: 262 },
        { t: 'Kampüs Wi-Fi', s: 'HTTP POST JSON', x: 476 },
        { t: 'Sunucu API', s: 'Tek Kaynak + İhlal', x: 690 },
        { t: 'Canlı Arayüz', s: 'Harita + Tabela', x: 904 }
      ];

      const body = `
        <text x="40" y="114" fill="#0F2A4A" font-size="14" font-weight="800" font-family="sans-serif">A. 4 KATMANLI DİSİPLİNLERARASI SİSTEM MİMARİSİ</text>
        ${layerCards
          .map(
            (l) => `
          <rect x="${l.x}" y="128" width="246" height="232" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
          <rect x="${l.x}" y="128" width="246" height="48" rx="8" fill="${l.color}" />
          <text x="${l.x + 14}" y="148" fill="#E2E8F0" font-size="10" font-weight="800" font-family="monospace">${l.num}</text>
          <text x="${l.x + 14}" y="167" fill="#FFFFFF" font-size="14" font-weight="800" font-family="sans-serif">${l.title}</text>
          ${l.items
            .map(
              (it, idx) => `
            <circle cx="${l.x + 20}" cy="${202 + idx * 36}" r="3.5" fill="${l.color}" />
            <text x="${l.x + 32}" y="${206 + idx * 36}" fill="#1E293B" font-size="11.5" font-weight="600" font-family="sans-serif">${escSvg(it)}</text>
          `
            )
            .join('')}
        `
          )
          .join('')}

        <text x="40" y="402" fill="#0F2A4A" font-size="14" font-weight="800" font-family="sans-serif">B. UÇTAN UCA GERÇEK ZAMANLI VERİ AKIŞ HATTI</text>
        <rect x="34" y="416" width="1052" height="148" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" />
        ${flowNodes
          .map(
            (n, i) => `
          <rect x="${n.x}" y="446" width="174" height="86" rx="8" fill="#FFFFFF" stroke="#0F2A4A" stroke-width="2" />
          <circle cx="${n.x + 22}" cy="468" r="11" fill="#0284C7" />
          <text x="${n.x + 22}" y="472" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="800" font-family="sans-serif">${i + 1}</text>
          <text x="${n.x + 42}" y="472" fill="#0F2A4A" font-size="13" font-weight="800" font-family="sans-serif">${n.t}</text>
          <text x="${n.x + 16}" y="505" fill="#475569" font-size="11.5" font-weight="600" font-family="sans-serif">${n.s}</text>
          ${i < flowNodes.length - 1 ? `<text x="${n.x + 194}" y="497" text-anchor="middle" fill="#0284C7" font-size="24" font-weight="800" font-family="sans-serif">→</text>` : ''}
        `
          )
          .join('')}

        <!-- Standart JSON Protokol Bandı -->
        <rect x="34" y="582" width="1052" height="82" rx="8" fill="#0B1220" />
        <text x="56" y="610" fill="#93C5FD" font-size="11.5" font-weight="800" font-family="sans-serif">TEK JSON TELEMETRİ PROTOKOLÜ (HTTP POST /api/v1/telemetry)</text>
        <text x="56" y="640" fill="#4ADE80" font-size="15" font-weight="700" font-family="monospace">{"node_id":"NODE-1","spot_id":"P-04","distance_cm":6.8,"status":"DOLU"}</text>
        <text x="1064" y="640" text-anchor="end" fill="#CBD5E1" font-size="11" font-family="sans-serif">Gizlilik Odaklı Temassız Algılama</text>
      `;
      return wrapPaftaBoard(meta, body, 'SİSTEM MİMARİSİ');
    }

    /* --- PAFTA 5: İLİŞKİSEL VERİ TABANI (ER) VE ALGORİTMA AKIŞ ŞEMASI --- */
    if (paftaId === 'pafta-5') {
      const body = `
        <!-- Sol: İlişkisel Veri Tabanı (ER) -->
        <rect x="34" y="96" width="546" height="568" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
        <rect x="34" y="96" width="546" height="36" rx="8" fill="#EFF6FF" />
        <text x="52" y="119" fill="#0F2A4A" font-size="13.5" font-weight="800" font-family="sans-serif">1. İLİŞKİSEL VERİ TABANI (ER) ŞEMASI</text>

        <!-- Tablo: otoparklar -->
        <rect x="56" y="152" width="224" height="148" rx="6" fill="#F8FAFC" stroke="#0F2A4A" stroke-width="2" />
        <rect x="56" y="152" width="224" height="28" rx="5" fill="#0F2A4A" />
        <text x="168" y="170" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="monospace">otoparklar</text>
        <text x="68" y="198" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">PK otopark_id (INT)</text>
        <text x="68" y="218" fill="#334155" font-size="10.5" font-family="monospace">   ad (VARCHAR)</text>
        <text x="68" y="238" fill="#334155" font-size="10.5" font-family="monospace">   alan_m2 (832)</text>
        <text x="68" y="258" fill="#334155" font-size="10.5" font-family="monospace">   toplam_kapasite (32)</text>
        <text x="68" y="278" fill="#059669" font-size="10" font-weight="700" font-family="monospace">   *sayımlar dinamik view</text>

        <!-- Tablo: sensor_dugumleri -->
        <rect x="328" y="152" width="228" height="148" rx="6" fill="#F8FAFC" stroke="#1D4ED8" stroke-width="2" />
        <rect x="328" y="152" width="228" height="28" rx="5" fill="#1D4ED8" />
        <text x="442" y="170" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="monospace">sensor_dugumleri</text>
        <text x="340" y="198" fill="#1E40AF" font-size="10.5" font-weight="800" font-family="monospace">PK node_id (NODE-1..4)</text>
        <text x="340" y="218" fill="#334155" font-size="10.5" font-family="monospace">FK otopark_id</text>
        <text x="340" y="238" fill="#334155" font-size="10.5" font-family="monospace">   ip_adresi (VARCHAR)</text>
        <text x="340" y="258" fill="#334155" font-size="10.5" font-family="monospace">   wifi_rssi_dbm (INT)</text>
        <text x="340" y="278" fill="#334155" font-size="10.5" font-family="monospace">   besleme (5V/2A)</text>

        <!-- Tablo: park_cepleri -->
        <rect x="56" y="362" width="234" height="264" rx="6" fill="#F8FAFC" stroke="#059669" stroke-width="2" />
        <rect x="56" y="362" width="234" height="28" rx="5" fill="#059669" />
        <text x="173" y="380" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="monospace">park_cepleri (32 satır)</text>
        <text x="68" y="408" fill="#065F46" font-size="10.5" font-weight="800" font-family="monospace">PK cep_id (P-01..P-32)</text>
        <text x="68" y="428" fill="#334155" font-size="10.5" font-family="monospace">FK otopark_id</text>
        <text x="68" y="448" fill="#334155" font-size="10.5" font-family="monospace">FK node_id</text>
        <text x="68" y="468" fill="#334155" font-size="10.5" font-family="monospace">   sira (UST | ALT)</text>
        <text x="68" y="488" fill="#334155" font-size="10.5" font-family="monospace">   tip (STANDART|ENGELLI)</text>
        <text x="68" y="508" fill="#334155" font-size="10.5" font-family="monospace">   son_mesafe_cm (FLOAT)</text>
        <text x="68" y="528" fill="#0F2A4A" font-size="10.5" font-weight="800" font-family="monospace">   durum (BOS|DOLU|RZV)</text>
        <text x="68" y="548" fill="#334155" font-size="10.5" font-family="monospace">   surus_m / yurume_m</text>
        <text x="68" y="568" fill="#334155" font-size="10.5" font-family="monospace">   guncelleme_zamani</text>
        <text x="68" y="604" fill="#64748B" font-size="9.5" font-family="sans-serif">Tek Doğru Kaynak: d+b+r === 32</text>

        <!-- Tablo: rezervasyonlar -->
        <rect x="328" y="362" width="228" height="224" rx="6" fill="#F8FAFC" stroke="#D97706" stroke-width="2" />
        <rect x="328" y="362" width="228" height="28" rx="5" fill="#D97706" />
        <text x="442" y="380" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="800" font-family="monospace">rezervasyonlar</text>
        <text x="340" y="408" fill="#92400E" font-size="10.5" font-weight="800" font-family="monospace">PK rezervasyon_id</text>
        <text x="340" y="428" fill="#334155" font-size="10.5" font-family="monospace">FK cep_id</text>
        <text x="340" y="448" fill="#334155" font-size="10.5" font-family="monospace">   tip (STANDART|ENGELLI)</text>
        <text x="340" y="468" fill="#334155" font-size="10.5" font-family="monospace">   kalan_sure_sn (900..0)</text>
        <text x="340" y="488" fill="#334155" font-size="10.5" font-family="monospace">   durum (AKTIF|ONAY|...)</text>
        <text x="340" y="508" fill="#DC2626" font-size="10.5" font-weight="700" font-family="monospace">   aktarilan_eski_cep</text>
        <text x="340" y="528" fill="#334155" font-size="10.5" font-family="monospace">   olusturma_zamani</text>

        <!-- PK / FK İlişki Okları -->
        <line x1="280" y1="220" x2="328" y2="220" stroke="#0F2A4A" stroke-width="2" />
        <text x="304" y="212" text-anchor="middle" fill="#0F2A4A" font-size="10" font-weight="800" font-family="monospace">1:4</text>
        <line x1="168" y1="300" x2="168" y2="362" stroke="#0F2A4A" stroke-width="2" />
        <text x="184" y="336" fill="#0F2A4A" font-size="10" font-weight="800" font-family="monospace">1:32</text>
        <path d="M 442 300 L 442 330 L 236 330 L 236 362" fill="none" stroke="#1D4ED8" stroke-width="2" />
        <text x="340" y="324" text-anchor="middle" fill="#1D4ED8" font-size="10" font-weight="800" font-family="monospace">1:8 (NODE → CEP)</text>
        <line x1="290" y1="474" x2="328" y2="474" stroke="#D97706" stroke-width="2" />
        <text x="309" y="466" text-anchor="middle" fill="#B45309" font-size="10" font-weight="800" font-family="monospace">1:N</text>

        <!-- Sağ: Algoritma Akış Şeması -->
        <rect x="596" y="96" width="490" height="568" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
        <rect x="596" y="96" width="490" height="36" rx="8" fill="#ECFDF5" />
        <text x="614" y="119" fill="#065F46" font-size="13.5" font-weight="800" font-family="sans-serif">2. EN YAKIN BOŞ CEP PUANLAMA &amp; İHLAL AKIŞI</text>

        ${[
          { y: 152, w: 340, bg: '#0F2A4A', fg: '#FFFFFF', t: '1. Sürücü Talebi (Standart / Engelli)' },
          { y: 222, w: 380, bg: '#EFF6FF', fg: '#0F2A4A', t: '2. Durumu "BOŞ" ve Uygun Tipteki Cepleri Süz' },
          { y: 292, w: 420, bg: '#ECFDF5', fg: '#065F46', t: '3. Maliyet = Sürüş_m × 0.4 + Yürüme_m × 0.6' },
          { y: 362, w: 390, bg: '#DBEAFE', fg: '#1E40AF', t: '4. En Düşük Maliyetli Cebi Seç → Bariyer + Rota + 15:00' },
          { y: 444, w: 390, bg: '#FEF3C7', fg: '#92400E', t: '5. Karar: Onaysız DOLU (<10 cm) Geldi mi?' }
        ]
          .map(
            (b, i) => `
          <rect x="${841 - b.w / 2}" y="${b.y}" width="${b.w}" height="46" rx="8" fill="${b.bg}" stroke="#0F2A4A" stroke-width="1.6" />
          <text x="841" y="${b.y + 27}" text-anchor="middle" fill="${b.fg}" font-size="11.5" font-weight="800" font-family="sans-serif">${escSvg(b.t)}</text>
          ${i < 4 ? `<line x1="841" y1="${b.y + 46}" x2="841" y2="${b.y + 70}" stroke="#0F2A4A" stroke-width="2" /><polygon points="836,${b.y + 64} 846,${b.y + 64} 841,${b.y + 72}" fill="#0F2A4A" />` : ''}
        `
          )
          .join('')}

        <!-- İki Dal: EVET (İhlal) vs HAYIR (Normal Onay / Zaman Aşımı) -->
        <line x1="740" y1="490" x2="740" y2="532" stroke="#DC2626" stroke-width="2" />
        <text x="728" y="516" text-anchor="end" fill="#DC2626" font-size="10.5" font-weight="800" font-family="sans-serif">EVET</text>
        <rect x="614" y="532" width="218" height="106" rx="8" fill="#FEF2F2" stroke="#DC2626" stroke-width="2" />
        <text x="723" y="556" text-anchor="middle" fill="#991B1B" font-size="11.5" font-weight="800" font-family="sans-serif">YETKİSİZ PARK İHLALİ</text>
        <text x="723" y="578" text-anchor="middle" fill="#7F1D1D" font-size="10.5" font-family="sans-serif">• Eski cebi DOLU yap</text>
        <text x="723" y="598" text-anchor="middle" fill="#7F1D1D" font-size="10.5" font-family="sans-serif">• Canlı bildirim &amp; IHLAL logu</text>
        <text x="723" y="618" text-anchor="middle" fill="#7F1D1D" font-size="10.5" font-weight="700" font-family="sans-serif">• En yakın yeni boş cebe aktar</text>

        <line x1="946" y1="490" x2="946" y2="532" stroke="#16A34A" stroke-width="2" />
        <text x="958" y="516" fill="#16A34A" font-size="10.5" font-weight="800" font-family="sans-serif">HAYIR</text>
        <rect x="850" y="532" width="218" height="106" rx="8" fill="#F0FDF4" stroke="#16A34A" stroke-width="2" />
        <text x="959" y="556" text-anchor="middle" fill="#166534" font-size="11.5" font-weight="800" font-family="sans-serif">NORMAL AKIŞ</text>
        <text x="959" y="578" text-anchor="middle" fill="#14532D" font-size="10.5" font-family="sans-serif">• "Geldim/Onayla" → DOLU</text>
        <text x="959" y="598" text-anchor="middle" fill="#14532D" font-size="10.5" font-family="sans-serif">• 00:00 Süre Dolumu → BOŞ</text>
        <text x="959" y="618" text-anchor="middle" fill="#14532D" font-size="10.5" font-weight="700" font-family="sans-serif">• Sayaçlar tek kaynaktan hesaplanır</text>
      `;
      return wrapPaftaBoard(meta, body, 'ER & ALGORİTMA');
    }

    /* --- PAFTA 6: WOKWİ IOT DEVRE ŞEMASI VE TEST DOĞRULAMA MATRİSİ --- */
    const rowsSvg = TEST_SCENARIOS.map((sc, idx) => {
      const y = 204 + idx * 66;
      const rec = testResults[sc.id];
      const badgeBg = rec ? (rec.passed ? '#DCFCE7' : '#FEE2E2') : '#E0F2FE';
      const badgeFg = rec ? (rec.passed ? '#166534' : '#991B1B') : '#0369A1';
      const badgeTxt = rec ? (rec.passed ? 'DOĞRULANDI' : 'HATA') : 'HAZIR';
      return `
        <rect x="590" y="${y}" width="478" height="54" rx="6" fill="#F8FAFC" stroke="#CBD5E1" />
        <text x="604" y="${y + 22}" fill="#0F2A4A" font-size="11.5" font-weight="800" font-family="monospace">${sc.id} · ${sc.name}</text>
        <text x="604" y="${y + 42}" fill="#475569" font-size="10.5" font-family="sans-serif">${sc.spotId} (${sc.distanceCm.toFixed(1)} cm) → ${sc.expectedSummary}</text>
        <rect x="972" y="${y + 14}" width="84" height="24" rx="12" fill="${badgeBg}" />
        <text x="1014" y="${y + 30}" text-anchor="middle" fill="${badgeFg}" font-size="10" font-weight="800" font-family="sans-serif">${badgeTxt}</text>
      `;
    }).join('');

    const body6 = `
      <!-- Sol: Wokwi Devre Şeması -->
      <rect x="34" y="96" width="526" height="568" rx="8" fill="#0B1526" stroke="#1E293B" stroke-width="2" />
      <text x="54" y="126" fill="#BAE6FD" font-size="13.5" font-weight="800" font-family="sans-serif">1. WOKWİ ESP32 + HC-SR04 + ÇİFT LED DEVRE ŞEMASI</text>

      <!-- ESP32 Kartı -->
      <rect x="64" y="168" width="164" height="278" rx="8" fill="#1E293B" stroke="#60A5FA" stroke-width="2" />
      <rect x="96" y="182" width="100" height="58" rx="4" fill="#94A3B8" />
      <text x="146" y="216" text-anchor="middle" fill="#0F172A" font-size="12" font-weight="800" font-family="monospace">ESP32</text>
      <text x="146" y="258" text-anchor="middle" fill="#93C5FD" font-size="10" font-weight="700" font-family="monospace">WROOM-32 · Wi-Fi</text>
      <text x="218" y="288" text-anchor="end" fill="#F87171" font-size="10" font-weight="700" font-family="monospace">5V / VIN ●</text>
      <text x="218" y="312" text-anchor="end" fill="#94A3B8" font-size="10" font-weight="700" font-family="monospace">GND ●</text>
      <text x="218" y="336" text-anchor="end" fill="#38BDF8" font-size="10" font-weight="700" font-family="monospace">GPIO 4 (TRIG) ●</text>
      <text x="218" y="360" text-anchor="end" fill="#FACC15" font-size="10" font-weight="700" font-family="monospace">GPIO 39 (ECHO) ●</text>
      <text x="218" y="392" text-anchor="end" fill="#FCA5A5" font-size="10" font-weight="700" font-family="monospace">GPIO 23 (DATA) ●</text>
      <text x="218" y="416" text-anchor="end" fill="#4ADE80" font-size="10" font-weight="700" font-family="monospace">GPIO 18/5 (CLK/L) ●</text>

      <!-- HC-SR04 Modülü -->
      <rect x="358" y="176" width="168" height="106" rx="8" fill="#1D4ED8" stroke="#93C5FD" stroke-width="2" />
      <circle cx="404" cy="218" r="22" fill="#E2E8F0" stroke="#475569" stroke-width="3" />
      <circle cx="404" cy="218" r="10" fill="#334155" />
      <circle cx="480" cy="218" r="22" fill="#E2E8F0" stroke="#475569" stroke-width="3" />
      <circle cx="480" cy="218" r="10" fill="#334155" />
      <text x="442" y="266" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="800" font-family="monospace">HC-SR04 (VCC · TRIG · ECHO · GND)</text>

      <!-- Bağlantı Telleri -->
      <path d="M 228 284 L 310 284 L 310 202 L 358 202" fill="none" stroke="#EF4444" stroke-width="2.2" />
      <path d="M 228 332 L 326 332 L 326 226 L 358 226" fill="none" stroke="#38BDF8" stroke-width="2.2" />
      <path d="M 228 356 L 340 356 L 340 250 L 358 250" fill="none" stroke="#FACC15" stroke-width="2.2" />
      <path d="M 228 308 L 296 308 L 296 472 L 486 472" fill="none" stroke="#94A3B8" stroke-width="2" stroke-dasharray="4 3" />

      <!-- Çift LED + 220 Ohm Dirençler -->
      <rect x="336" y="346" width="194" height="148" rx="8" fill="#132238" stroke="#334155" stroke-width="1.5" />
      <text x="433" y="368" text-anchor="middle" fill="#E2E8F0" font-size="11" font-weight="800" font-family="sans-serif">DURUM LED DEVRESİ (220 Ω)</text>
      <!-- Kırmızı LED hattı -->
      <line x1="228" y1="388" x2="366" y2="388" stroke="#EF4444" stroke-width="2.2" />
      <rect x="366" y="381" width="44" height="14" rx="3" fill="#FDE68A" stroke="#D97706" />
      <text x="388" y="391" text-anchor="middle" fill="#78350F" font-size="8.5" font-weight="800" font-family="monospace">220Ω</text>
      <circle cx="448" cy="388" r="12" fill="#EF4444" stroke="#FCA5A5" stroke-width="2" />
      <text x="488" y="392" fill="#FCA5A5" font-size="10" font-weight="700" font-family="sans-serif">DOLU</text>

      <!-- Yeşil LED hattı -->
      <line x1="228" y1="414" x2="318" y2="414" stroke="#22C55E" stroke-width="2.2" />
      <line x1="318" y1="414" x2="318" y2="438" stroke="#22C55E" stroke-width="2.2" />
      <line x1="318" y1="438" x2="366" y2="438" stroke="#22C55E" stroke-width="2.2" />
      <rect x="366" y="431" width="44" height="14" rx="3" fill="#FDE68A" stroke="#D97706" />
      <text x="388" y="441" text-anchor="middle" fill="#78350F" font-size="8.5" font-weight="800" font-family="monospace">220Ω</text>
      <circle cx="448" cy="438" r="12" fill="#22C55E" stroke="#86EFAC" stroke-width="2" />
      <text x="488" y="442" fill="#86EFAC" font-size="10" font-weight="700" font-family="sans-serif">BOŞ</text>

      <!-- Besleme Notu -->
      <rect x="64" y="516" width="466" height="122" rx="8" fill="#132238" stroke="#334155" />
      <text x="82" y="542" fill="#F8FAFC" font-size="12" font-weight="800" font-family="sans-serif">Donanım Bileşen Özeti (Pilot Saha: 32 Cep)</text>
      <text x="82" y="566" fill="#CBD5E1" font-size="11" font-family="sans-serif">• 4× ESP32-WROOM-32 (NODE-1..NODE-4, her düğümde 8 cep)</text>
      <text x="82" y="588" fill="#CBD5E1" font-size="11" font-family="sans-serif">• 32× HC-SR04 ultrasonik sensör + 32× Kırmızı/Yeşil LED + 220 Ω direnç</text>
      <text x="82" y="610" fill="#CBD5E1" font-size="11" font-family="sans-serif">• 5V / 2A regüle besleme (düğüm yükü ~250–300 mA) + Kampüs Wi-Fi</text>

      <!-- Sağ: Test Doğrulama Matrisi -->
      <rect x="576" y="96" width="510" height="568" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
      <rect x="576" y="96" width="510" height="36" rx="8" fill="#ECFDF5" />
      <text x="594" y="119" fill="#065F46" font-size="13.5" font-weight="800" font-family="sans-serif">2. WOKWİ TEST DOĞRULAMA MATRİSİ (TS-01 .. TS-04)</text>

      <text x="594" y="162" fill="#475569" font-size="11" font-family="sans-serif">Tüm senaryolar aynı eşik ve gürültü filtresi yazılım motorundan geçirilir:</text>
      <text x="594" y="182" fill="#0F2A4A" font-size="11" font-weight="700" font-family="monospace">≤0 cm: Filtre  |  &lt;10 cm: DOLU  |  10–15 cm: Histerezis  |  &gt;15 cm: BOŞ</text>
      ${rowsSvg}

      <!-- Karar Doğruluk Tablosu -->
      <rect x="590" y="486" width="478" height="152" rx="8" fill="#F8FAFC" stroke="#CBD5E1" />
      <text x="608" y="512" fill="#0F2A4A" font-size="12" font-weight="800" font-family="sans-serif">Sensör Karar ve Paket İletim Kuralları</text>
      <text x="608" y="538" fill="#7C3AED" font-size="11" font-weight="700" font-family="monospace">mesafe ≤ 0.0 cm    → Geçersiz ölçüm, paket GÖNDERİLMEZ</text>
      <text x="608" y="562" fill="#DC2626" font-size="11" font-weight="700" font-family="monospace">0 &lt; mesafe &lt; 10.0  → DOLU (Kırmızı LED) + HTTP POST</text>
      <text x="608" y="586" fill="#D97706" font-size="11" font-weight="700" font-family="monospace">10.0 ≤ d ≤ 15.0    → Histerezis ölü bandı (durum korunur)</text>
      <text x="608" y="610" fill="#16A34A" font-size="11" font-weight="700" font-family="monospace">mesafe &gt; 15.0 cm   → BOŞ (Yeşil LED) + HTTP POST</text>
    `;
    return wrapPaftaBoard(meta, body6, 'WOKWİ & TESTLER');
  }

  /* ========================================================================
     AÇILIŞ REHBERİ: "ŞİMŞEK" 12 ADIMLIK BOL ÖRNEKLİ DEV SÜRÜCÜ REHBERİ
     (Sıfır teknik jargon — 4 bloklu yapı: Anlatım, Mini Görsel, 2-3 Örnek, Özet)
     ======================================================================== */
  const WELCOME_INTRO_SUBTITLE =
    'Yozgat Bozok Üniversitesi Mühendislik-Mimarlık Fakültesi Akıllı Otopark Rehberi — Kapıdan girmeden boş yerinizi görün, ayırın ve tek dokunuşla park edin.';

  const WELCOME_TOUR_STEPS = Object.freeze([
    {
      step: 1,
      topic: 'Otopark Rehberi',
      title: 'Hoş Geldin! Ben Şimşek, Bu Site Ne İşe Yarar?',
      text: 'Merhaba! Ben Şimşek, bu otoparkta senin direksiyondaki yol arkadaşın ve araban olacağım. Bu site, Yozgat Bozok Üniversitesi Mühendislik-Mimarlık Fakültesi otoparkında boş yer arama derdini bitirmek için yapıldı. Daha kapıdan içeri girmeden hangi yerin boş olduğunu görür, yerini ayırır, yol tarifini alır ve tek tuşla park edersin.',
      examples: [
        'Sabah 08:55’te derse ya da işe yetişmeye çalışıyorsun; otoparkta tur atıp vakit kaybetmek yerine siteyi açıp boş yeri 2 saniyede buluyorsun.',
        'Yağmurlu bir günde bina kapısına en yakın boş yeri seçip ıslanmadan hemen içeri giriyorsun.',
        'Fakülteye ilk kez gelen bir misafirsin, otoparkın düzenini bilmiyorsun; site seni elinden tutup doğrudan boş yere götürüyor.'
      ],
      summary: 'Hiç çekinme, 12 kısa adımda ekrandaki her kutunun ve tuşun ne işe yaradığını örneklerle göstereceğim.'
    },
    {
      step: 2,
      topic: 'Işıklı Tabela',
      title: 'Üstteki Siyah Işıklı Tabela Nasıl Okunur?',
      text: "Ekranın hemen üstündeki siyah tabelada otoparkta toplam 32 yer olduğu, şu an kaç yerin boş, kaç yerin dolu ve kaç engelli yerinin boş olduğu canlı yazar. En dikkat çekici büyük yanıp sönen yeşil kutu toplam boş yeri, parlayan mavi kutu engelli boş yerini, '← Üst: 6 | Alt: 5 →' yazısı ise hangi sırada daha çok boşluk olduğunu gösterir.",
      examples: [
        "Yeşil kutuda 'BOŞ 11' ve yanında 'Üst: 6 | Alt: 5' görüyorsan otoparkta 11 boş yer var ve üst sıra biraz daha ferah demektir.",
        "Mavi kutuda 'ENGELLİ BOŞ 1' parlıyorsa engelli sürücüler için ayrılmış yerlerden biri şu an boş ve hazır demektir; '0' yazarsa ikisi de doludur."
      ],
      summary: 'Kapıdan girmeden önce gözün ilk olarak büyük parlayan yeşil BOŞ ve mavi ENGELLİ BOŞ sayılarına gitsin.'
    },
    {
      step: 3,
      topic: 'Harita Renkleri',
      title: 'Haritadaki 4 Renk Ne Anlama Gelir? (Yeşil, Mavi, Kırmızı, Sarı)',
      text: 'Ortadaki 32 kutu otoparkın kuş bakışı haritasıdır. Yanıp sönen YEŞİL kutular hemen park edebileceğin normal boş yerlerdir. Yanıp sönen MAVİ kutular (P-01 ve P-02) fakülte kapısına en yakın engelli boş yerleridir. Üstünde araba ve KIRMIZI nokta olanlar doludur. SARI olanlar ise bir sürücü için 15 dakikalığına ayrılmıştır.',
      examples: [
        'Normal bir araçla geldiysen parlayan YEŞİL kutulardan herhangi birine bakarsın (örneğin P-04 veya P-08).',
        'Engelli aracınla geldiysen sol üstte canlı MAVİ parlayan P-02 hemen dikkatini çeker, kapıya sadece birkaç adım uzaklıktadır.',
        'Üstünde araba ve kırmızı ışık gördüğün P-03 doludur, oraya tıklasan bile yeni park yeri olarak seçemezsin.'
      ],
      summary: 'Yeşil = Normal Boş, Mavi Parlayan = Engelli Boş, Kırmızı = Dolu, Sarı = 15 dk Ayrılmış.'
    },
    {
      step: 4,
      topic: 'Yer Seçme & Ayırma',
      title: 'Boş Yer Seçmenin ve Ayırmanın 2 Kolay Yolu',
      text: "1. Yol (En Kolayı): Sağ üstte 'Standart' veya 'Engelli' seçip büyük kırmızı 'En Yakın Boş Cebi Öner' tuşuna bas; sistem kapıya en yakın boş yeri bulur ve haritada yolunu çizer. 2. Yol: Haritadan gözüne kestirdiğin herhangi bir parlayan yeşil ya da mavi kutuya kendin tıkla ve sağdaki '15 dk Rezerve Et' tuşuna bas. 15 dakika içinde gelmezsen diğer sürücüler beklemesin diye yer otomatik tekrar boşa düşer.",
      examples: [
        "Elinde ağır dosyalar veya valiz var; 'Standart' deyip 'En Yakın Boş Cebi Öner' tuşuna basınca site otomatik olarak kapıya en yakın P-08'i seçer.",
        "Engelli sürücüsün; 'Engelli' seçeneğine basıp öneri isteyince site doğrudan mavi parlayan P-02'yi ayırır.",
        '"Ben çıkışa yakın durayım, işim bitince çabuk çıkayım" dersen haritanın sağ altındaki yeşil P-32 kutusuna kendin tıklayıp ayırırsın.'
      ],
      summary: "İster 'En Yakın Boş Cebi Öner'e bas, ister haritadan beğendiğin parlayan yeşil/mavi yere tıkla."
    },
    {
      step: 5,
      topic: 'Altın Bilgi Kutusu',
      title: 'Sağdaki Altın-Sarı Bilgi Kutusu Nasıl Kullanılır?',
      text: 'Haritadan bir yere tıkladığında bütün detaylar sağdaki büyük altın-sarı kutuda açılır. Üstte ayırdığın yerin 15 dakikalık geri sayımı, ortada o yerin numarası, girişten arabayla kaç saniyede gideceğin ve arabadan inince bina kapısına kaç saniyede yürüyeceğin yazar. En altta ise basacağın 3 büyük işlem tuşu durur.',
      examples: [
        "P-08'e tıkladın; sarı kutuda 'Ana Girişe Yürüme: 4.3 m (~4 sn)' yazıyor — yani arabadan inip sadece 4 saniyede fakülte kapısındasın!",
        "P-32'ye tıkladın; yürüyüş süresi biraz daha uzun ama çıkış kapısının hemen yanında olduğu için işin bitince saniyeler içinde otoparktan çıkabilirsin."
      ],
      summary: 'Haritadan hangi yere tıklarsan tıkla, tüm mesafe bilgileri ve büyük işlem tuşları sağdaki sarı kutuda açılır.'
    },
    {
      step: 6,
      topic: 'Sür & Park Et',
      title: 'Direksiyona Geç: Şimşek ile Park Etme ve Çıkış Yapma',
      text: "Ortadaki koyu siyah yolun sol başında üstünde 'SEN' yazan kırmızı yarış arabası sensin! Boş bir yer seçip sağdaki büyük YEŞİL 'Buraya Sür ve Park Et' tuşuna bastığında bariyer kalkar, ben çizilen yolu izleyip o cebe girerim ve ışık kırmızıya döner. İşin bitince 'Otoparktan Çıkış Yap' tuşuna basman yeter; çıkışa doğru giderim ve yerimiz tekrar yeşile (engelliyse maviye) döner.",
      examples: [
        "P-10 boş yerini seçip yeşil tuşa bastın; bariyer açılır, Şimşek yoldan ilerleyip P-10'a girer ve yukarıdaki 'BOŞ 11' sayısı anında '10'a düşer.",
        "2 saat sonra işin bitti; 'Otoparktan Çıkış Yap' tuşuna basınca Şimşek sağdaki çıkıştan ayrılır ve boş yer sayısı tekrar '11' olur."
      ],
      summary: 'Park etmek için büyük YEŞİL tuşa, otoparktan ayrılmak için ÇIKIŞ tuşuna basman yeterli.'
    },
    {
      step: 7,
      topic: 'İhlal Koruması',
      title: 'Başkası Senin Ayırdığın Yere Park Ederse Ne Olur?',
      text: 'Diyelim ki kendine 15 dakikalığına bir yer ayırdın ama sen oraya varmadan başka bir sürücü yanlışlıkla senin sarı yerine arabasını bıraktı. Hiç üzülme! Her yerin tepesindeki akıllı göz bunu anında fark eder, ekranda sana haber verir ve seni kapıda bekletmeden otomatik olarak kapıya en yakın başka bir boş yeri hemen senin adına ayırıp yolunu oraya çevirir.',
      examples: [
        "Sen kapıdan girerken dikkatsiz bir sürücü senin ayırdığın P-08'e girdi; sistem seni yolda bırakmaz, saniyesinde P-10'u senin için ayırıp yeni oku çizer.",
        'Ayrıca sistemde kesinlikle görüntü kaydı veya araç kimlik taraması yoktur; kimsenin fotoğrafı ya da kişisel bilgisi çekilmeden sadece temassız mesafe ölçümüyle güvenle çalışır.'
      ],
      summary: 'Yerine başkası girerse sistem otomatik yeni boş yer bulur; sen hiç mağdur olmazsın.'
    },
    {
      step: 8,
      topic: 'Canlı Trafik',
      title: 'Üst Menüdeki "Canlı Trafik" Tuşu Ne İşe Yarar?',
      text: "En üstteki kırmızı menünün sağ tarafındaki 'Canlı Trafik' tuşu, otoparkı tek başına canlı bir gün yaşıyormuş gibi çalıştırır. Bastığında 2-3 saniyede bir gerçekçi şekilde arabalar girer, çıkar, ışıklar yeşilden kırmızıya ya da kırmızıdan yeşile döner ve üstteki sayılar kendiliğinden değişir. Tekrar basınca durur.",
      examples: [
        'Arkadaşına ya da hocana "Bak bu otopark gün içinde böyle canlı çalışıyor" diye göstermek istersen sadece Canlı Trafik tuşuna basıp ekranı izlemen yeter.',
        'Sen kendi kırmızı arabanı bir yere park ettiysen korkma; Canlı Trafik diğer yerleri hareketlendirirken senin arabanı asla yerinden oynatmaz!'
      ],
      summary: "Otoparkı kendi kendine hareketli görmek için sağ üstteki 'Canlı Trafik' tuşuna basıp aç/kapat."
    },
    {
      step: 9,
      topic: 'Jüri Demoları',
      title: '"Jüri Demoları" Menüsü Nedir? (Tek Tıkla 4 Hazır Gösteri)',
      text: "Üst menüdeki 'Jüri Demoları ▾' tuşuna tıkladığında 4 tane hazır canlı gösteri açılır. Hiç tek tek uğraşmadan tek bir tuşla sistemin en zorlu durumlarda bile nasıl kusursuz çalıştığını film izler gibi izleyebilirsin: (1) Akıllı Öneri & Rezervasyon, (2) Yetkisiz Park İhlali, (3) Hatalı Ölçüm Engelleme ve (4) 15 Dakikalık Süre Dolunca Otomatik İptal (5 saniyede hızlı gösterim).",
      examples: [
        '"Başkası benim yerime girerse ne oluyor görmek istiyorum" dersen 2. demoya bas — gözünün önünde başka araba girer, sistem anında yeni boş yer bulur!',
        '"15 dakika beklemeden süre dolunca ne olduğunu görmek istiyorum" dersen 4. demoya bas — saat 5 saniyede biter ve yer otomatik yeşile döner.',
        '"Yağmur ya da kar yağınca sensör yanılır mı?" diye merak edersen 3. demoya bas — hatalı ölçümün nasıl elendiğini canlı görürsün.'
      ],
      summary: "Tüm özel durumları tek tıkla canlı izlemek için üstteki 'Jüri Demoları ▾' menüsünü kullan."
    },
    {
      step: 10,
      topic: 'Yönetici Ekranı',
      title: '"Yönetici" Sekmesi Ne İşe Yarar?',
      text: "Üst menüdeki 'Yönetici' sekmesi, otoparkı yöneten görevlilerin kontrol odasıdır. Otoparkın yüzde kaç dolu olduğunu, sabah 08:00'den akşam 18:00'e kadar en kalabalık saatleri, 4 sensör grubunun çalışıp çalışmadığını ve bu sistem sayesinde sürücülerin ne kadar zaman ve egzoz gazı tasarrufu yaptığını gösterir. İçerideki canlı kayıt listeleri ve olay günlüğü de buradadır.",
      examples: [
        'Fakülte yönetimi "Otopark en çok saat kaçta doluyor?" diye merak ettiğinde buradaki grafiğe bakıp sabah 09:00 ve öğlen 13:00 saatlerinin en yoğun olduğunu tek bakışta görür.',
        '"Bu sistem çevreye ne fayda sağladı?" sorusunun cevabı buradaki tasarruf sayacında (kazanılan dakika ve önlenen egzoz dumanı) canlı olarak artar.'
      ],
      summary: "Yoğunluk grafiklerini, saatlik doluluğu ve çevre tasarrufunu görmek için 'Yönetici' sekmesine tıkla."
    },
    {
      step: 11,
      topic: 'Simülatör Rehberi',
      title: '"Simülatör" Sekmesi Ne İşe Yarar? (Kendi Elinle Dene!)',
      text: "Üst menüdeki 'Simülatör' sekmesi, bir park yerinin tepesindeki mesafe ölçerin nasıl çalıştığını kendi elinle denemen içindir. İstediğin bir park yerini seçip sürgüyü oynatarak arabanın yaklaşıp uzaklaşmasını taklit edebilirsin; araba yaklaşınca kırmızı ışık yanar, uzaklaşınca yeşil ışık yanar! Hazır 4 test tuşuyla da tek tıkla deneme yapabilirsin.",
      examples: [
        'Sürgüyü arabaya yaklaştırıp küçük bir sayıya çektiğinde ışığın anında KIRMIZIYA dönüp haritada o yerin DOLU olduğunu canlı görürsün.',
        'Sürgüyü uzaklaştırdığında ışık YEŞİLE döner ve haritada o yer tekrar BOŞ olur.',
        "Hatalı ölçüm test tuşuna (-1.0 cm) bastığında sistem 'Bu hatalı yankı, dikkate alma!' deyip otopark düzenini hiç bozmaz."
      ],
      summary: "Araba yaklaşınca ışığın nasıl renk değiştirdiğini kendin denemek için 'Simülatör' sekmesine geç."
    },
    {
      step: 12,
      topic: 'Paftalar, QR & Rehber',
      title: '"Paftalar", "Mimari", "QR" & "Rehber" Tuşları — Artık Hazırsın!',
      text: "Son 4 tuş da projenin belgesi ve kolay erişimi içindir: 'Paftalar' bölümünde otoparkın 6 adet teknik çizimi vardır, üstüne tıklayıp büyütebilir hatta yazdırabilirsin. 'Mimari' bölümünde bu projeyi hangi bölümden hangi öğrencilerin nasıl birleştirerek yaptığı yazar. 'QR' tuşuna basınca ekranda karekod çıkar; telefonundan okutup siteyi cebinde anında açabilirsin. Bir şeyi unutursan sağ üstteki 'Rehber' tuşuna basıp beni her zaman geri çağırabilirsin!",
      examples: [
        "Telefondan denemek istersen sağ üstteki 'QR' tuşuna basıp ekrandaki karekodu telefonundan okutman yeter.",
        "Projenin kroki çizimini kağıda bastırmak istersen 'Paftalar' bölümünden istediğin çizimi açıp 'Yazdır / PDF Kaydet' tuşuna basarsın.",
        '"Mavi kutu neydi ya?" diye 5 dakika sonra aklına takılırsa sağ üstteki Rehber tuşuna bas, alttaki 3. noktaya tıklayıp hemen bak!'
      ],
      summary: 'Artık sitenin tam ustasısın — aşağıdaki büyük kırmızı tuşa bas, marşa basalım!'
    }
  ]);

  const SIMSEK_MASCOT_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 205" class="simsek-mascot-svg" role="img" aria-label="Şimşek Kırmızı Yarış Arabası Maskotu">
      <defs>
        <linearGradient id="sm-body-red" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#F87171"/>
          <stop offset="28%" stop-color="#EF4444"/>
          <stop offset="72%" stop-color="#DC2626"/>
          <stop offset="100%" stop-color="#991B1B"/>
        </linearGradient>
        <linearGradient id="sm-hood-shine" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="sm-bolt" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#FEF08A"/>
          <stop offset="55%" stop-color="#FACC15"/>
          <stop offset="100%" stop-color="#F97316"/>
        </linearGradient>
        <linearGradient id="sm-glass" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#FFFFFF"/>
          <stop offset="100%" stop-color="#E0F2FE"/>
        </linearGradient>
      </defs>

      <!-- Zemin Gölgesi -->
      <ellipse cx="172" cy="176" rx="136" ry="15" fill="rgba(15, 23, 42, 0.22)" />

      <!-- Motor Rölanti Sallanan Gövde Grubu -->
      <g class="simsek-idle-body">
        <!-- Arka Yarış Spoyleri -->
        <path d="M 36 86 L 20 62 L 64 56 L 78 82 Z" fill="#B91C1C" stroke="#7F1D1D" stroke-width="2" />
        <path d="M 24 62 L 66 56 L 72 64 L 30 70 Z" fill="#EF4444" />

        <!-- Ana Aerodinamik Kırmızı Gövde -->
        <path d="M 42 138 C 36 116 44 92 78 86 L 118 52 C 142 36 196 36 226 52 L 266 84 C 304 92 318 110 314 138 C 312 152 296 158 276 158 L 62 158 C 46 158 44 148 42 138 Z"
              fill="url(#sm-body-red)" stroke="#7F1D1D" stroke-width="2.5" />

        <!-- Kaput Parlak Yansıması -->
        <path d="M 122 56 C 148 42 192 42 220 56 L 254 84 L 106 84 Z" fill="url(#sm-hood-shine)" />

        <!-- Ön Cam ve Canlı Gülen Gözler -->
        <path d="M 126 58 C 148 46 194 46 218 58 L 244 88 C 216 94 144 94 114 88 Z"
              fill="url(#sm-glass)" stroke="#991B1B" stroke-width="2.4" />
        <!-- Üst Göz Kapağı Parıltısı -->
        <path d="M 128 60 C 154 52 190 52 216 60" fill="none" stroke="#DC2626" stroke-width="4" stroke-linecap="round" />

        <!-- Sol Göz -->
        <g transform="translate(154, 73)">
          <ellipse cx="0" cy="0" rx="13" ry="11" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
          <circle cx="3" cy="1" r="6.5" fill="#0284C7" />
          <circle cx="4" cy="1" r="3.4" fill="#0F172A" />
          <circle cx="6" cy="-2" r="2.1" fill="#FFFFFF" />
        </g>
        <!-- Sağ Göz -->
        <g transform="translate(200, 73)">
          <ellipse cx="0" cy="0" rx="13" ry="11" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
          <circle cx="3" cy="1" r="6.5" fill="#0284C7" />
          <circle cx="4" cy="1" r="3.4" fill="#0F172A" />
          <circle cx="6" cy="-2" r="2.1" fill="#FFFFFF" />
        </g>

        <!-- Yan Sarı-Turuncu Şimşek Çizgisi -->
        <path d="M 52 118 L 116 102 L 104 118 L 166 106 L 138 128 L 154 128 L 88 144 L 102 126 Z"
              fill="url(#sm-bolt)" stroke="#B45309" stroke-width="1.5" stroke-linejoin="round" />

        <!-- Kapı Numarası Rozeti -->
        <circle cx="94" cy="108" r="13" fill="#FEF08A" stroke="#D97706" stroke-width="1.6" />
        <text x="94" y="113" text-anchor="middle" fill="#B91C1C" font-size="12" font-weight="900" font-family="sans-serif">95</text>

        <!-- Ön Farlar -->
        <ellipse cx="294" cy="112" rx="11" ry="7" transform="rotate(-14 294 112)" fill="#FEF9C3" stroke="#F59E0B" stroke-width="1.8" />
        <ellipse cx="294" cy="112" rx="5" ry="3.5" transform="rotate(-14 294 112)" fill="#FFFFFF" />

        <!-- Gülümseyen Ön Tampon -->
        <path d="M 244 134 Q 272 150 302 135" fill="none" stroke="#7F1D1D" stroke-width="3.2" stroke-linecap="round" />
        <path d="M 250 136 Q 272 146 296 137 Q 272 142 250 136 Z" fill="#FFFFFF" />

        <!-- Arka Tekerlek -->
        <g transform="translate(96, 152)">
          <circle cx="0" cy="0" r="26" fill="#1E293B" stroke="#0F172A" stroke-width="3" />
          <circle cx="0" cy="0" r="14" fill="#E2E8F0" stroke="#DC2626" stroke-width="3" />
          <circle cx="0" cy="0" r="5" fill="#DC2626" />
          <line x1="-11" y1="0" x2="11" y2="0" stroke="#64748B" stroke-width="2" />
          <line x1="0" y1="-11" x2="0" y2="11" stroke="#64748B" stroke-width="2" />
        </g>

        <!-- Ön Tekerlek -->
        <g transform="translate(242, 152)">
          <circle cx="0" cy="0" r="26" fill="#1E293B" stroke="#0F172A" stroke-width="3" />
          <circle cx="0" cy="0" r="14" fill="#E2E8F0" stroke="#DC2626" stroke-width="3" />
          <circle cx="0" cy="0" r="5" fill="#DC2626" />
          <line x1="-11" y1="0" x2="11" y2="0" stroke="#64748B" stroke-width="2" />
          <line x1="0" y1="-11" x2="0" y2="11" stroke="#64748B" stroke-width="2" />
        </g>
      </g>
    </svg>
  `;

  /* ========================================================================
     GERÇEKÇİ ÜSTTEN GÖRÜNÜMLÜ ŞİMŞEK MCQUEEN YARIŞ ARABASI SVG'Sİ
     (Aerodinamik yakut-kırmızı gövde, kaputta 95 & amblem, canlı gözler,
      yan şimşek grafiği, arka spoyler, siyah yarış lastikleri, far konileri)
     ======================================================================== */
  let simsekSvgSeq = 0;

  function buildSimsekTopSvg(orientation) {
    simsekSvgSeq += 1;
    const uid = simsekSvgSeq;
    if (orientation === 'up' || orientation === 'down') {
      const tr = orientation === 'down' ? 'transform="rotate(180 22 32)"' : '';
      return `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 64" width="28" height="42" fill="none" class="simsek-vert-svg" aria-hidden="true">
          <defs>
            <linearGradient id="sv-red-${uid}" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#991B1B"/>
              <stop offset="28%" stop-color="#EF4444"/>
              <stop offset="52%" stop-color="#DC2626"/>
              <stop offset="80%" stop-color="#B91C1C"/>
              <stop offset="100%" stop-color="#7F1D1D"/>
            </linearGradient>
            <linearGradient id="sv-bolt-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#FEF08A"/>
              <stop offset="55%" stop-color="#FACC15"/>
              <stop offset="100%" stop-color="#F97316"/>
            </linearGradient>
            <linearGradient id="sv-beam-${uid}" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stop-color="#FEF9C3" stop-opacity="0.7"/>
              <stop offset="100%" stop-color="#FEF9C3" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <g ${tr}>
            <!-- Hafif Ön Far Işık Konileri -->
            <polygon points="10,7 6,0 16,0" fill="url(#sv-beam-${uid})" />
            <polygon points="34,7 28,0 38,0" fill="url(#sv-beam-${uid})" />
            <!-- 4 Siyah Yarış Lastiği -->
            <rect x="4" y="13" width="4.2" height="11" rx="2" fill="#0F1115" />
            <rect x="35.8" y="13" width="4.2" height="11" rx="2" fill="#0F1115" />
            <rect x="4" y="40" width="4.2" height="12" rx="2" fill="#0F1115" />
            <rect x="35.8" y="40" width="4.2" height="12" rx="2" fill="#0F1115" />
            <!-- Aerodinamik Kavisli Yarış Gövdesi -->
            <path d="M 11 9 C 15 5 29 5 33 9 L 36.5 18 C 37.8 25 37.8 39 36.2 48 L 33.5 56 C 29 59 15 59 10.5 56 L 7.8 48 C 6.2 39 6.2 25 7.5 18 Z"
                  fill="url(#sv-red-${uid})" stroke="#450A0A" stroke-width="1.3" />
            <!-- Kaput Parlaklık & Altın Yarış Şeridi -->
            <path d="M 15 10 Q 22 7.5 29 10 L 27.5 18.5 Q 22 17 16.5 18.5 Z" fill="rgba(254, 226, 226, 0.25)" />
            <path d="M 18 12.5 L 22 10.5 L 26 12.5 L 22 15.5 Z" fill="#FACC15" stroke="#991B1B" stroke-width="0.6" />
            <!-- Ön Cam ve Canlı Şimşek Gözleri -->
            <path d="M 11.5 20.5 Q 22 17.5 32.5 20.5 L 30.5 29 Q 22 27.5 13.5 29 Z" fill="#F8FAFC" stroke="#7F1D1D" stroke-width="1" />
            <path d="M 12 20.8 Q 22 18.5 32 20.8" fill="none" stroke="#B91C1C" stroke-width="2.2" />
            <ellipse cx="17.5" cy="24.4" rx="2.6" ry="2.2" fill="#0284C7" />
            <circle cx="17.5" cy="24.0" r="1.2" fill="#0F172A" />
            <circle cx="18.2" cy="23.4" r="0.6" fill="#FFFFFF" />
            <ellipse cx="26.5" cy="24.4" rx="2.6" ry="2.2" fill="#0284C7" />
            <circle cx="26.5" cy="24.0" r="1.2" fill="#0F172A" />
            <circle cx="27.2" cy="23.4" r="0.6" fill="#FFFFFF" />
            <!-- Tavan 95 Numarası -->
            <circle cx="22" cy="36.5" r="5.5" fill="#FEF08A" stroke="#B45309" stroke-width="0.9" />
            <text x="22" y="38.8" text-anchor="middle" fill="#991B1B" font-size="6.8" font-weight="900" font-family="sans-serif">95</text>
            <!-- Yan Sarı-Turuncu Şimşek Grafikleri -->
            <path d="M 8.5 24 L 12 28 L 9.5 33 L 12.5 37 L 9 47" stroke="url(#sv-bolt-${uid})" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M 35.5 24 L 32 28 L 34.5 33 L 31.5 37 L 35 47" stroke="url(#sv-bolt-${uid})" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
            <!-- Arka Cam -->
            <path d="M 14.5 44.5 Q 22 43.2 29.5 44.5 L 28 50 Q 22 51 16 50 Z" fill="#450A0A" opacity="0.65" />
            <!-- Arka Kırmızı Yarış Spoyleri -->
            <path d="M 7.5 53.5 Q 22 51.5 36.5 53.5 L 35.5 58 Q 22 56.5 8.5 58 Z" fill="#EF4444" stroke="#450A0A" stroke-width="1" />
            <!-- Ön Farlar & Arka Stop Işıkları -->
            <ellipse cx="13" cy="9.5" rx="3" ry="1.6" fill="#FEF9C3" />
            <ellipse cx="31" cy="9.5" rx="3" ry="1.6" fill="#FEF9C3" />
            <rect x="11" y="57.2" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5" />
            <rect x="27.5" y="57.2" width="5.5" height="1.8" rx="0.9" fill="#FCA5A5" />
          </g>
        </svg>`;
    }

    // Sağa bakan (+X, 0 derece) yüksek detaylı aerodinamik Şimşek McQueen SVG
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 42" width="66" height="36" fill="none" class="simsek-horiz-svg" aria-hidden="true">
        <defs>
          <linearGradient id="sh-red-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#991B1B"/>
            <stop offset="25%" stop-color="#EF4444"/>
            <stop offset="50%" stop-color="#DC2626"/>
            <stop offset="78%" stop-color="#B91C1C"/>
            <stop offset="100%" stop-color="#7F1D1D"/>
          </linearGradient>
          <linearGradient id="sh-bolt-${uid}" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#F97316"/>
            <stop offset="50%" stop-color="#FACC15"/>
            <stop offset="100%" stop-color="#FEF08A"/>
          </linearGradient>
          <linearGradient id="sh-beam-${uid}" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stop-color="#FEF9C3" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#FEF9C3" stop-opacity="0"/>
          </linearGradient>
        </defs>

        <!-- Sıcak Beyaz Ön Far Işık Konileri -->
        <polygon points="62,10 75,4 75,16" fill="url(#sh-beam-${uid})" />
        <polygon points="62,32 75,26 75,38" fill="url(#sh-beam-${uid})" />

        <!-- 4 Gerçekçi Siyah Yarış Lastiği -->
        <rect x="13" y="3.5" width="12" height="4.2" rx="2" fill="#090B0E" stroke="#334155" stroke-width="0.6" />
        <rect x="43" y="3.5" width="11.5" height="4.2" rx="2" fill="#090B0E" stroke="#334155" stroke-width="0.6" />
        <rect x="13" y="34.3" width="12" height="4.2" rx="2" fill="#090B0E" stroke="#334155" stroke-width="0.6" />
        <rect x="43" y="34.3" width="11.5" height="4.2" rx="2" fill="#090B0E" stroke="#334155" stroke-width="0.6" />

        <!-- Ana Aerodinamik Kavisli Kırmızı Gövde -->
        <path d="M 8 10 C 12 6.8 25 6.2 38 6.5 L 55 7.8 C 61 9 64.5 13.5 64.5 21 C 64.5 28.5 61 33 55 34.2 L 38 35.5 C 25 35.8 12 35.2 8 32 C 5.5 28 5.5 14 8 10 Z"
              fill="url(#sh-red-${uid})" stroke="#450A0A" stroke-width="1.4" />

        <!-- Arka Yarış Spoyleri -->
        <path d="M 4.5 7.5 Q 8.5 21 4.5 34.5 L 9.5 33.5 Q 12 21 9.5 8.5 Z" fill="#EF4444" stroke="#450A0A" stroke-width="1.1" />

        <!-- Yan Sarı-Turuncu-Altın Şimşek Grafikleri -->
        <path d="M 15 8.5 L 25 11.5 L 21 8.5 L 33 11.5 L 29 9.5 L 40 11" stroke="url(#sh-bolt-${uid})" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M 15 33.5 L 25 30.5 L 21 33.5 L 33 30.5 L 29 32.5 L 40 31" stroke="url(#sh-bolt-${uid})" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />

        <!-- Arka Cam -->
        <path d="M 13 14.5 Q 15 21 13 27.5 L 20 26 Q 21.5 21 20 16 Z" fill="#450A0A" opacity="0.65" />

        <!-- Tavan Yarış Rozeti: 95 -->
        <circle cx="28" cy="21" r="6.2" fill="#FEF08A" stroke="#B45309" stroke-width="1" />
        <text x="28" y="23.4" text-anchor="middle" fill="#991B1B" font-size="7.5" font-weight="900" font-family="sans-serif">95</text>

        <!-- Ön Cam ve Canlı Karakterli Şimşek Gözleri -->
        <path d="M 36.5 11.5 Q 41 21 36.5 30.5 L 47 28.5 Q 49.5 21 47 13.5 Z" fill="#F8FAFC" stroke="#7F1D1D" stroke-width="1.1" />
        <path d="M 45.8 13.6 Q 48 21 45.8 28.4" fill="none" stroke="#B91C1C" stroke-width="2.2" />
        <!-- Üst Göz -->
        <ellipse cx="42.2" cy="17" rx="2.3" ry="2.6" fill="#0284C7" />
        <circle cx="42.8" cy="17" r="1.2" fill="#0F172A" />
        <circle cx="43.5" cy="16.2" r="0.65" fill="#FFFFFF" />
        <!-- Alt Göz -->
        <ellipse cx="42.2" cy="25" rx="2.3" ry="2.6" fill="#0284C7" />
        <circle cx="42.8" cy="25" r="1.2" fill="#0F172A" />
        <circle cx="43.5" cy="24.2" r="0.65" fill="#FFFFFF" />

        <!-- Kaput Altın Yarış Amblemi ve Parlak Yansıma -->
        <path d="M 49.5 14.5 L 59 15.5 Q 61.5 21 59 26.5 L 49.5 27.5 Q 51 21 49.5 14.5 Z" fill="rgba(255, 237, 213, 0.18)" />
        <path d="M 52 17.5 L 57.5 21 L 52 24.5 L 54 21 Z" fill="#FACC15" stroke="#991B1B" stroke-width="0.6" />

        <!-- Ön Farlar & Arka Kırmızı Stop Işıkları -->
        <ellipse cx="61.5" cy="11.5" rx="2" ry="3" fill="#FEF9C3" />
        <ellipse cx="61.5" cy="30.5" rx="2" ry="3" fill="#FEF9C3" />
        <rect x="6" y="11" width="2" height="5" rx="1" fill="#FCA5A5" />
        <rect x="6" y="26" width="2" height="5" rx="1" fill="#FCA5A5" />
      </svg>`;
  }

  /* ========================================================================
     AÇILIŞ REHBERİ: 12 ADIMLIK BİREBİR SİTE MİNİ GÖRSEL ÖNİZLEMELERİ
     (Her adıma özel gerçek renklerde, ok ve etiketli canlı mini ekran maketleri)
     ======================================================================== */
  function renderWelcomeStepPreview(stepNumber) {
    switch (stepNumber) {
      case 1:
        return `
          <div class="mini-ui-stage mini-ui-stage--scene">
            <div class="mini-road-scene mini-road-scene--hero">
              <div class="mini-bozok-wrap" title="Yozgat Bozok Üniversitesi">
                <img src="bozok-logo.png" alt="Yozgat Bozok Üniversitesi" class="mini-bozok-img" />
                <span>YOBÜ M.M.F.</span>
              </div>
              <div class="mini-scene-car">
                ${buildSimsekTopSvg('right')}
                <span class="mini-sen-pill">SEN</span>
              </div>
              <div class="mini-scene-arrows" aria-hidden="true"><span>&rsaquo;</span><span>&rsaquo;</span></div>
              <div class="mini-hero-counters">
                <div class="mini-hero-free-pill"><span>BOŞ</span><strong>11</strong></div>
                <div class="mini-hero-blue-pill"><span>ENGELLİ BOŞ</span><strong>1</strong></div>
              </div>
            </div>
            <div class="mini-ui-caption">Bozok M.M.F. girişinde bekleyen kırmızı araban (Şimşek) ve anlık parlayan boş yer sayıları</div>
          </div>`;

      case 2:
        return `
          <div class="mini-ui-stage">
            <div class="mini-sign-replica">
              <span class="ms-pill ms-pill--brand">M.M.F. OTOPARKI</span>
              <span class="ms-pill">TOPLAM <strong>32</strong></span>
              <span class="ms-pill ms-pill--free-big">BOŞ <strong>11</strong></span>
              <span class="ms-pill ms-pill--occ">DOLU <strong>21</strong></span>
              <span class="ms-pill ms-pill--dis-glow">ENGELLİ BOŞ <strong>1</strong></span>
              <span class="ms-pill ms-pill--dir">&larr; Üst: <strong>6</strong> | Alt: <strong>5</strong> &rarr;</span>
            </div>
            <div class="mini-callouts-row">
              <span class="mini-callout mini-callout--green">&#9650; Toplam boş yer</span>
              <span class="mini-callout mini-callout--blue">&#9650; Engelli boş yer</span>
              <span class="mini-callout">&#9650; Üst / Alt sıra boşları</span>
            </div>
          </div>`;

      case 3:
        return `
          <div class="mini-ui-stage">
            <div class="mini-bays-quartet">
              <div class="mini-bay-demo">
                <div class="mini-bay-card mini-bay-card--free">
                  <b>P-04</b>
                  <span class="mini-bay-led mini-bay-led--green"></span>
                  <small class="mini-free-tag">BOŞ</small>
                </div>
                <span class="mini-bay-desc">&uarr; Normal boş</span>
              </div>
              <div class="mini-bay-demo">
                <div class="mini-bay-card mini-bay-card--dis-blue">
                  <b>P-02 <i class="mini-wheel-badge">&#9855;</i></b>
                  <span class="mini-bay-led mini-bay-led--blue"></span>
                  <small class="mini-blue-tag">ENG. BOŞ</small>
                </div>
                <span class="mini-bay-desc">&uarr; Engelli boş</span>
              </div>
              <div class="mini-bay-demo">
                <div class="mini-bay-card mini-bay-card--occ">
                  <b>P-03</b>
                  <span class="mini-bay-car-icon"></span>
                  <small>DOLU</small>
                </div>
                <span class="mini-bay-desc">&uarr; Şu an dolu</span>
              </div>
              <div class="mini-bay-demo">
                <div class="mini-bay-card mini-bay-card--rzv">
                  <b>P-08</b>
                  <span class="mini-bay-clock">15:00</span>
                  <small>REZERVE</small>
                </div>
                <span class="mini-bay-desc">&uarr; 15 dk ayrılmış</span>
              </div>
            </div>
          </div>`;

      case 4:
        return `
          <div class="mini-ui-stage">
            <div class="mini-two-ways">
              <div class="mini-way-row">
                <span class="mini-way-tag">1. YOL</span>
                <div class="mini-seg-box"><span class="is-on">Standart</span><span>Engelli</span></div>
                <span class="mini-cta-chip mini-cta-chip--crimson">En Yakın Boş Cebi Öner</span>
                <span class="mini-flow-arrow" aria-hidden="true">- - &rarr;</span>
                <span class="mini-picked-bay">P-08 SEÇİLDİ</span>
              </div>
              <div class="mini-way-row">
                <span class="mini-way-tag mini-way-tag--alt">2. YOL</span>
                <span class="mini-picked-bay">Yeşil P-04</span>
                <span class="mini-picked-bay mini-picked-bay--blue">Mavi P-02</span>
                <span class="mini-flow-arrow" aria-hidden="true">&rarr;</span>
                <span class="mini-cta-chip mini-cta-chip--crimson">15 dk Rezerve Et</span>
              </div>
            </div>
          </div>`;

      case 5:
        return `
          <div class="mini-ui-stage">
            <div class="mini-gold-panel-replica">
              <div class="mini-gold-col">
                <div class="mini-gold-head">Aktif Rezervasyon · Sağ Sarı Kutu</div>
                <div class="mini-gold-timer"><span>P-08</span><strong>15:00</strong></div>
                <div class="mini-gold-specs">
                  <div><span>Girişten Sürüş</span><b>25.8 m (~10 sn)</b></div>
                  <div><span>Ana Girişe Yürüme</span><b>4.3 m (~4 sn)</b></div>
                </div>
              </div>
              <div class="mini-gold-btns">
                <span class="mini-cta-chip mini-cta-chip--crimson">15 dk Rezerve Et</span>
                <span class="mini-cta-chip mini-cta-chip--green">Buraya Sür ve Park Et</span>
                <span class="mini-cta-chip mini-cta-chip--dark">Simülatörde Test Et</span>
              </div>
            </div>
          </div>`;

      case 6:
        return `
          <div class="mini-ui-stage">
            <div class="mini-drive-preview">
              <div class="mini-drive-track">
                <span class="mini-barrier-open" title="Açılan giriş bariyeri"></span>
                <div class="mini-gliding-car">${buildSimsekTopSvg('right')}</div>
                <div class="mini-scene-arrows" aria-hidden="true"><span>&rsaquo;</span><span>&rsaquo;</span></div>
                <div class="mini-scene-bay mini-scene-bay--user mini-scene-bay--sm">
                  <span class="mini-bay-id">P-10</span>
                  <span class="mini-bay-lbl">SENİN</span>
                </div>
              </div>
              <div class="mini-btn-pair">
                <span class="mini-cta-chip mini-cta-chip--green">Buraya Sür ve Park Et</span>
                <span class="mini-cta-chip mini-cta-chip--red">Otoparktan Çıkış Yap</span>
              </div>
            </div>
          </div>`;

      case 7:
        return `
          <div class="mini-ui-stage">
            <div class="mini-violation-strip">
              <div class="mini-v-step">
                <span class="mini-v-num">1</span>
                <strong>Gri araç P-08'e girer</strong>
                <small>Senin ayırdığın sarı yer</small>
              </div>
              <span class="mini-v-arrow" aria-hidden="true">&rarr;</span>
              <div class="mini-v-step mini-v-step--alert">
                <span class="mini-v-num">2</span>
                <strong>Anında Uyarı!</strong>
                <small>Akıllı göz hemen yakalar</small>
              </div>
              <span class="mini-v-arrow" aria-hidden="true">&rarr;</span>
              <div class="mini-v-step mini-v-step--ok">
                <span class="mini-v-num">3</span>
                <strong>Yeni yer: P-10</strong>
                <small>Rota otomatik güncellenir</small>
              </div>
            </div>
          </div>`;

      case 8:
        return `
          <div class="mini-ui-stage">
            <div class="mini-traffic-preview">
              <div class="mini-traffic-pill">
                <span class="mini-traffic-dot"></span>
                <strong>Canlı Trafik: Açık</strong>
              </div>
              <div class="mini-traffic-bays">
                <span class="mt-bay mt-bay--free">P-04 BOŞ</span>
                <span class="mt-bay mt-bay--occ">P-07 DOLU</span>
                <span class="mt-bay mt-bay--user">P-08 SEN (Korunur)</span>
                <span class="mt-bay mt-bay--blue">P-02 ENG.</span>
              </div>
              <span class="mini-traffic-counter">BOŞ: 11 &harr; 10 &harr; 12</span>
            </div>
          </div>`;

      case 9:
        return `
          <div class="mini-ui-stage">
            <div class="mini-demo-menu-replica">
              <div class="mini-demo-head">Jüri Demoları &#9662; · Tek Tıkla 4 Hazır Gösteri</div>
              <div class="mini-demo-grid">
                <div class="mini-demo-item"><i class="md-dot md-dot--blue"></i><span><b>1. Akıllı Öneri</b><small>En yakın yer + rota</small></span></div>
                <div class="mini-demo-item"><i class="md-dot md-dot--red"></i><span><b>2. Park İhlali</b><small>Otomatik yeni yer</small></span></div>
                <div class="mini-demo-item"><i class="md-dot md-dot--purple"></i><span><b>3. Hatalı Ölçüm</b><small>Yankı eleme testi</small></span></div>
                <div class="mini-demo-item"><i class="md-dot md-dot--amber"></i><span><b>4. 5 sn Zaman Aşımı</b><small>Otomatik boşa dönüş</small></span></div>
              </div>
            </div>
          </div>`;

      case 10:
        return `
          <div class="mini-ui-stage">
            <div class="mini-admin-replica">
              <div class="mini-admin-donut">
                <span class="mini-donut-ring"><strong>%65.6</strong><small>DOLULUK</small></span>
              </div>
              <div class="mini-admin-bars" aria-label="Saatlik doluluk sütunları">
                <div class="mab-col"><i style="height:42%"></i><span>08</span></div>
                <div class="mab-col mab-col--peak"><i style="height:92%"></i><span>09</span></div>
                <div class="mab-col mab-col--peak"><i style="height:86%"></i><span>11</span></div>
                <div class="mab-col mab-col--peak"><i style="height:95%"></i><span>13</span></div>
                <div class="mab-col mab-col--live"><i style="height:66%"></i><span>14</span></div>
                <div class="mab-col"><i style="height:35%"></i><span>18</span></div>
              </div>
              <div class="mini-admin-eco">
                <span>Çevre Kazanımı</span>
                <strong>+52.5 dk</strong>
                <small>945 g daha az egzoz</small>
              </div>
            </div>
          </div>`;

      case 11:
        return `
          <div class="mini-ui-stage">
            <div class="mini-sim-replica">
              <div class="mini-sim-sensor-box">
                <span class="ms-sensor-bar">Üst Mesafe Ölçer</span>
                <span class="ms-waves">)))</span>
                <span class="ms-car-block">Araç</span>
              </div>
              <div class="mini-sim-controls">
                <div class="ms-slider-line">
                  <span>Yakın (Kırmızı)</span>
                  <span class="ms-slider-track"><i class="ms-slider-knob"></i></span>
                  <span>Uzak (Yeşil)</span>
                </div>
                <div class="ms-lamps">
                  <span class="ms-lamp ms-lamp--red">● DOLU</span>
                  <span class="ms-lamp ms-lamp--green">● BOŞ</span>
                  <span class="ms-lamp ms-lamp--purple">✕ Hatalı Ölçüm Yoksay</span>
                </div>
              </div>
            </div>
          </div>`;

      default:
        return `
          <div class="mini-ui-stage">
            <div class="mini-four-cards">
              <div class="mini-extra-card"><strong>Paftalar</strong><span>6 teknik çizimi büyüt ve yazdır / PDF kaydet</span></div>
              <div class="mini-extra-card"><strong>Mimari</strong><span>Proje ekibi ve disiplinlerarası yapı</span></div>
              <div class="mini-extra-card"><strong>QR Karekod</strong><span>Telefonundan okutup siteyi cebinde aç</span></div>
              <div class="mini-extra-card mini-extra-card--gold"><strong>Rehber</strong><span>Unutursan Şimşek'i her zaman geri çağır!</span></div>
            </div>
          </div>`;
    }
  }

  const ParkingData = Object.freeze({
    PROJECT_META,
    INITIAL_FREE_SPOT_IDS,
    DISABLED_SPOT_IDS,
    MAIN_ENTRANCE_COORD,
    ESP32_NODES,
    HOURLY_OCCUPANCY_PROFILE,
    HARDWARE_POWER_SPECS,
    INITIAL_DISTANCES_CM,
    TEST_SCENARIOS,
    ARCHITECTURE_LAYERS,
    DATA_FLOW_STEPS,
    TEAM_MEMBERS,
    ESP32_CPP_CODE,
    PAFTA_CATALOG,
    QREncoder,
    WELCOME_INTRO_SUBTITLE,
    WELCOME_TOUR_STEPS,
    SIMSEK_MASCOT_SVG,
    buildSimsekTopSvg,
    renderWelcomeStepPreview,
    createInitialSpots,
    renderPaftaSvg
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ParkingData;
  } else {
    globalScope.ParkingData = ParkingData;
  }
})(typeof window !== 'undefined' ? window : globalThis);
