/*
 * Exemplo de firmware ESP32 — envio de telemetria para a Plataforma de Manutenção
 * ---------------------------------------------------------------------------
 * Publica as variáveis de um equipamento via MQTT no tópico:
 *     cmms/{TAG}/telemetry   payload JSON {"temperatura":61.2,"vibracao":2.1,...}
 *
 * Variáveis aceitas pela plataforma (chaves do JSON):
 *   temperatura (°C) · vibracao (mm/s) · corrente (A) · tensao (V)
 *   rotacao (RPM)    · pressao (bar)   · umidade (%)  · horas (h)
 *
 * A TAG deve existir no cadastro de equipamentos (ex.: MOT-101).
 * Sem campo "ts", o servidor usa a hora de recebimento.
 *
 * Bibliotecas (Arduino IDE / PlatformIO):
 *   - PubSubClient (Nick O'Leary)
 *   - ArduinoJson 7
 *
 * IMPORTANTE: as leituras abaixo são PLACEHOLDERS. Substitua lerTemperatura(),
 * lerVibracao() e lerCorrente() pela leitura real dos seus sensores
 * (ex.: DS18B20/PT100+MAX31865, acelerômetro MPU6050/ADXL345 com cálculo de
 * velocidade RMS, SCT-013 com cálculo de corrente RMS).
 */
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// ---------- Configuração ----------
const char* WIFI_SSID     = "SUA_REDE";
const char* WIFI_PASSWORD = "SUA_SENHA";
const char* MQTT_HOST     = "192.168.0.10";   // IP do computador que roda o servidor
const uint16_t MQTT_PORT  = 1883;
const char* MQTT_USER     = "";               // preencha se o broker exigir
const char* MQTT_PASS     = "";
const char* TAG_EQUIP     = "MOT-101";
const unsigned long INTERVALO_MS = 60000;     // 1 leitura por minuto

WiFiClient wifi;
PubSubClient mqtt(wifi);
String topico;

// ---------- Leituras (substituir pelos sensores reais) ----------
float lerTemperatura() { return NAN; }  // °C
float lerVibracao()    { return NAN; }  // mm/s RMS
float lerCorrente()    { return NAN; }  // A RMS

void conectarWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print('.'); }
  Serial.printf("\nWi-Fi OK, IP %s\n", WiFi.localIP().toString().c_str());
}

void conectarMQTT() {
  while (!mqtt.connected()) {
    String id = String("esp32-") + TAG_EQUIP + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    bool ok = strlen(MQTT_USER) ? mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASS) : mqtt.connect(id.c_str());
    if (!ok) { Serial.printf("MQTT falhou (rc=%d), nova tentativa em 5 s\n", mqtt.state()); delay(5000); }
  }
}

void setup() {
  Serial.begin(115200);
  topico = String("cmms/") + TAG_EQUIP + "/telemetry";
  conectarWiFi();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
}

unsigned long ultimo = 0;
void loop() {
  if (WiFi.status() != WL_CONNECTED) conectarWiFi();
  if (!mqtt.connected()) conectarMQTT();
  mqtt.loop();

  if (millis() - ultimo >= INTERVALO_MS) {
    ultimo = millis();
    JsonDocument doc;
    float t = lerTemperatura(), v = lerVibracao(), i = lerCorrente();
    // Só envia o que foi realmente medido: valores inválidos não entram na análise.
    if (!isnan(t)) doc["temperatura"] = t;
    if (!isnan(v)) doc["vibracao"] = v;
    if (!isnan(i)) doc["corrente"] = i;
    if (doc.size() == 0) { Serial.println("Nenhuma leitura válida — configure os sensores."); return; }
    char buf[256];
    size_t n = serializeJson(doc, buf);
    bool ok = mqtt.publish(topico.c_str(), (const uint8_t*)buf, n, false);
    Serial.printf("%s %s -> %s\n", ok ? "Enviado" : "FALHA", topico.c_str(), buf);
  }
}

/*
 * Alternativa sem MQTT — HTTP:
 *   POST http://{servidor}:3001/api/iot/ingest/MOT-101
 *   Cabeçalhos: Content-Type: application/json
 *               X-Device-Key: {valor de DEVICE_KEY no server/.env}
 *   Corpo:      {"temperatura":61.2,"vibracao":2.1}
 *   Resposta:   202 {"accepted":2}
 * (use a biblioteca HTTPClient do ESP32)
 */
