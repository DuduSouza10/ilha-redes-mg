//! Painéis da barra de menus (como os do Mac): som e saída de áudio, Wi-Fi, Wi-Fi e Bluetooth ligados ou
//! desligados, brilho da tela e bateria. Tudo pelo próprio Windows, sem abrir as telas dele.

use serde::Serialize;

#[derive(Serialize, Clone, Default)]
pub struct Som {
    /// 0 a 100
    pub volume: u32,
    pub mudo: bool,
    pub saidas: Vec<Saida>,
}

#[derive(Serialize, Clone)]
pub struct Saida {
    pub id: String,
    pub nome: String,
    pub atual: bool,
}

#[derive(Serialize, Clone)]
pub struct Rede {
    pub nome: String,
    /// 0 a 100
    pub sinal: u32,
    pub protegida: bool,
    pub conectada: bool,
    /// o Windows já tem a senha dela guardada
    pub salva: bool,
}

#[derive(Serialize, Clone, Default)]
pub struct Radios {
    pub wifi: Option<bool>,
    pub bluetooth: Option<bool>,
}

/// como o PC está ligado na rede agora: pelo cabo, pelo Wi-Fi (ou pelos dois)
#[derive(Serialize, Clone, Default)]
pub struct Conexao {
    pub cabo: bool,
    pub wifi: bool,
}

#[derive(Serialize, Clone)]
pub struct Bateria {
    pub pct: u8,
    pub tomada: bool,
    /// minutos que ainda dá (só na bateria e quando o Windows sabe)
    pub minutos: Option<u32>,
    pub economia: bool,
}

#[cfg(windows)]
#[allow(non_snake_case)]
mod w {
    use super::*;
    use windows::core::{GUID, HRESULT, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{HANDLE, PROPERTYKEY};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};

    fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    /* ---------- som ---------- */

    /// a interface (não documentada, mas usada por todos os trocadores de saída de áudio) que escolhe o
    /// aparelho de som padrão do Windows
    #[windows_core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: windows_core::IUnknown {
        fn GetMixFormat(&self, id: PCWSTR, f: *mut *mut core::ffi::c_void) -> HRESULT;
        fn GetDeviceFormat(&self, id: PCWSTR, d: i32, f: *mut *mut core::ffi::c_void) -> HRESULT;
        fn ResetDeviceFormat(&self, id: PCWSTR) -> HRESULT;
        fn SetDeviceFormat(&self, id: PCWSTR, a: *mut core::ffi::c_void, b: *mut core::ffi::c_void) -> HRESULT;
        fn GetProcessingPeriod(&self, id: PCWSTR, d: i32, a: *mut i64, b: *mut i64) -> HRESULT;
        fn SetProcessingPeriod(&self, id: PCWSTR, a: *mut i64) -> HRESULT;
        fn GetShareMode(&self, id: PCWSTR, m: *mut core::ffi::c_void) -> HRESULT;
        fn SetShareMode(&self, id: PCWSTR, m: *mut core::ffi::c_void) -> HRESULT;
        fn GetPropertyValue(&self, id: PCWSTR, k: *const core::ffi::c_void, v: *mut core::ffi::c_void) -> HRESULT;
        fn SetPropertyValue(&self, id: PCWSTR, k: *const core::ffi::c_void, v: *mut core::ffi::c_void) -> HRESULT;
        fn SetDefaultEndpoint(&self, id: PCWSTR, papel: u32) -> HRESULT;
        fn SetEndpointVisibility(&self, id: PCWSTR, v: i32) -> HRESULT;
    }

    fn volume_padrao() -> Option<IAudioEndpointVolume> {
        com();
        unsafe {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
            dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
        }
    }

    pub fn som() -> Som {
        com();
        let mut s = Som::default();
        unsafe {
            if let Some(v) = volume_padrao() {
                s.volume = (v.GetMasterVolumeLevelScalar().unwrap_or(0.0) * 100.0).round() as u32;
                s.mudo = v.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            }
            let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return s };
            let atual = en.GetDefaultAudioEndpoint(eRender, eConsole).ok().and_then(|d| d.GetId().ok()).map(|p| {
                let t = p.to_string().unwrap_or_default();
                CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
                t
            });
            let Ok(lista) = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else { return s };
            let n = lista.GetCount().unwrap_or(0);
            for i in 0..n {
                let Ok(d) = lista.Item(i) else { continue };
                let Ok(p) = d.GetId() else { continue };
                let id = p.to_string().unwrap_or_default();
                CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
                // PKEY_Device_FriendlyName {a45c254e-df1c-4efd-8020-67d146a850e0}, 14
                let k = PROPERTYKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };
                let nome = d.OpenPropertyStore(STGM_READ).ok().and_then(|ps| ps.GetValue(&k).ok()).map(|v| v.to_string()).unwrap_or_default();
                s.saidas.push(Saida { atual: Some(&id) == atual.as_ref(), id, nome: if nome.trim().is_empty() { "Alto-falantes".into() } else { nome } });
            }
        }
        s
    }

    pub fn definir_volume(v: u32) {
        if let Some(e) = volume_padrao() {
            unsafe {
                let _ = e.SetMasterVolumeLevelScalar((v.min(100) as f32) / 100.0, std::ptr::null());
                if v > 0 {
                    let _ = e.SetMute(false, std::ptr::null());
                }
            }
        }
    }

    pub fn definir_mudo(m: bool) {
        if let Some(e) = volume_padrao() {
            unsafe {
                let _ = e.SetMute(m, std::ptr::null());
            }
        }
    }

    /// escolhe por onde sai o som (fone, caixa, monitor…), para tudo: apps, mídia e chamadas
    pub fn definir_saida(id: &str) -> Result<(), String> {
        com();
        unsafe {
            let pc: IPolicyConfig = CoCreateInstance(&GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9), None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let h = HSTRING::from(id);
            for papel in 0..3u32 {
                pc.SetDefaultEndpoint(PCWSTR(h.as_ptr()), papel).ok().map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    /* ---------- Wi-Fi e Bluetooth ligados ou desligados ---------- */

    pub fn radios() -> Radios {
        use windows::Devices::Radios::{Radio, RadioKind, RadioState};
        let mut r = Radios::default();
        let Ok(lista) = Radio::GetRadiosAsync().and_then(|o| o.join()) else { return r };
        for i in 0..lista.Size().unwrap_or(0) {
            let Ok(x) = lista.GetAt(i) else { continue };
            let ligado = x.State().map(|s| s == RadioState::On).unwrap_or(false);
            match x.Kind() {
                Ok(RadioKind::WiFi) => r.wifi = Some(r.wifi.unwrap_or(false) || ligado),
                Ok(RadioKind::Bluetooth) => r.bluetooth = Some(r.bluetooth.unwrap_or(false) || ligado),
                _ => {}
            }
        }
        r
    }

    pub fn definir_radio(tipo: &str, ligar: bool) -> Result<(), String> {
        use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
        let acesso = Radio::RequestAccessAsync().and_then(|o| o.join()).map_err(|e| e.to_string())?;
        if acesso != RadioAccessStatus::Allowed {
            return Err("O Windows não deixou mudar (veja Privacidade › Rádios nas Configurações)".into());
        }
        let alvo = if tipo == "bluetooth" { RadioKind::Bluetooth } else { RadioKind::WiFi };
        let lista = Radio::GetRadiosAsync().and_then(|o| o.join()).map_err(|e| e.to_string())?;
        for i in 0..lista.Size().unwrap_or(0) {
            let Ok(x) = lista.GetAt(i) else { continue };
            if x.Kind().ok() == Some(alvo) {
                let _ = x.SetStateAsync(if ligar { RadioState::On } else { RadioState::Off }).and_then(|o| o.join());
            }
        }
        Ok(())
    }

    /* ---------- redes Wi-Fi ---------- */
    use windows::Win32::NetworkManagement::WiFi::*;

    struct Wlan(HANDLE);
    impl Drop for Wlan {
        fn drop(&mut self) {
            unsafe {
                WlanCloseHandle(self.0, None);
            }
        }
    }

    /// abre o Wi-Fi do Windows e devolve a primeira placa de Wi-Fi
    fn placa() -> Option<(Wlan, GUID)> {
        unsafe {
            let (mut ver, mut h) = (0u32, HANDLE::default());
            if WlanOpenHandle(2, None, &mut ver, &mut h) != 0 {
                return None;
            }
            let w = Wlan(h);
            let mut lista: *mut WLAN_INTERFACE_INFO_LIST = std::ptr::null_mut();
            if WlanEnumInterfaces(w.0, None, &mut lista) != 0 || lista.is_null() {
                return None;
            }
            let g = if (*lista).dwNumberOfItems > 0 { Some((*lista).InterfaceInfo[0].InterfaceGuid) } else { None };
            WlanFreeMemory(lista as *const core::ffi::c_void);
            Some((w, g?))
        }
    }

    fn ssid_de(s: &DOT11_SSID) -> String {
        String::from_utf8_lossy(&s.ucSSID[..(s.uSSIDLength as usize).min(32)]).to_string()
    }

    /// redes por perto (pede ao Windows para procurar de novo; a lista nova chega em poucos segundos)
    pub fn redes(procurar: bool) -> Vec<Rede> {
        let Some((w, g)) = placa() else { return vec![] };
        let mut out: Vec<Rede> = Vec::new();
        unsafe {
            if procurar {
                let _ = WlanScan(w.0, &g, None, None, None);
            }
            let mut nl: *mut WLAN_AVAILABLE_NETWORK_LIST = std::ptr::null_mut();
            if WlanGetAvailableNetworkList(w.0, &g, 0, None, &mut nl) != 0 || nl.is_null() {
                return out;
            }
            let n = (*nl).dwNumberOfItems as usize;
            let itens = std::slice::from_raw_parts((*nl).Network.as_ptr(), n);
            for it in itens {
                let nome = ssid_de(&it.dot11Ssid);
                if nome.trim().is_empty() {
                    continue;
                }
                let r = Rede { nome: nome.clone(), sinal: it.wlanSignalQuality.min(100), protegida: it.bSecurityEnabled.as_bool(), conectada: it.dwFlags & 1 != 0, salva: it.dwFlags & 2 != 0 };
                // a mesma rede aparece uma vez por perfil: fica a melhor
                match out.iter_mut().find(|x| x.nome == nome) {
                    Some(x) => {
                        x.sinal = x.sinal.max(r.sinal);
                        x.conectada |= r.conectada;
                        x.salva |= r.salva;
                    }
                    None => out.push(r),
                }
            }
            WlanFreeMemory(nl as *const core::ffi::c_void);
        }
        out.sort_by(|a, b| b.conectada.cmp(&a.conectada).then(b.sinal.cmp(&a.sinal)));
        out
    }

    fn xml(s: &str) -> String {
        s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
    }

    /// conecta numa rede: com a senha guardada, aberta ou com a senha digitada (o Windows guarda para a próxima)
    pub fn conectar(nome: &str, senha: Option<String>) -> Result<(), String> {
        let (w, g) = placa().ok_or("Sem placa de Wi-Fi")?;
        unsafe {
            let mut nl: *mut WLAN_AVAILABLE_NETWORK_LIST = std::ptr::null_mut();
            if WlanGetAvailableNetworkList(w.0, &g, 0, None, &mut nl) != 0 || nl.is_null() {
                return Err("Não deu para ler as redes".into());
            }
            let n = (*nl).dwNumberOfItems as usize;
            let itens = std::slice::from_raw_parts((*nl).Network.as_ptr(), n);
            let achada = itens.iter().filter(|it| ssid_de(&it.dot11Ssid) == nome).max_by_key(|it| (it.dwFlags & 2 != 0) as u8).copied();
            WlanFreeMemory(nl as *const core::ffi::c_void);
            let it = achada.ok_or("Rede não encontrada")?;
            let perfil_salvo = String::from_utf16_lossy(&it.strProfileName).trim_end_matches('\0').to_string();
            let perfil = if !perfil_salvo.is_empty() && senha.is_none() {
                perfil_salvo
            } else {
                let auth = match it.dot11DefaultAuthAlgorithm {
                    DOT11_AUTH_ALGO_80211_OPEN => "open",
                    DOT11_AUTH_ALGO_WPA_PSK => "WPAPSK",
                    DOT11_AUTH_ALGO_WPA3_SAE | DOT11_AUTH_ALGO_WPA3 => "WPA3SAE",
                    _ => "WPA2PSK",
                };
                let seg = if auth == "open" {
                    "<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>".to_string()
                } else {
                    let s = senha.clone().ok_or("senha")?;
                    format!("<authEncryption><authentication>{auth}</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{}</keyMaterial></sharedKey>", xml(&s))
                };
                let n = xml(nome);
                let perfil_xml = format!("<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{n}</name><SSIDConfig><SSID><name>{n}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security>{seg}</security></MSM></WLANProfile>");
                let mut motivo = 0u32;
                let e = WlanSetProfile(w.0, &g, 0, &HSTRING::from(perfil_xml), PCWSTR::null(), true, None, &mut motivo);
                if e != 0 {
                    return Err(format!("O Windows recusou a rede (erro {e})"));
                }
                nome.to_string()
            };
            let hp = HSTRING::from(perfil);
            let par = WLAN_CONNECTION_PARAMETERS { wlanConnectionMode: wlan_connection_mode_profile, strProfile: PCWSTR(hp.as_ptr()), pDot11Ssid: std::ptr::null_mut(), pDesiredBssidList: std::ptr::null_mut(), dot11BssType: dot11_BSS_type_infrastructure, dwFlags: 0 };
            let e = WlanConnect(w.0, &g, &par, None);
            if e != 0 {
                return Err(format!("Não conectou (erro {e})"));
            }
        }
        Ok(())
    }

    pub fn desconectar() {
        if let Some((w, g)) = placa() {
            unsafe {
                WlanDisconnect(w.0, &g, None);
            }
        }
    }

    /* ---------- brilho ---------- */
    /// brilho do monitor principal: pelo próprio monitor (DDC/CI) ou, em notebook, pelo Windows (WMI)
    fn monitores() -> Vec<windows::Win32::Devices::Display::PHYSICAL_MONITOR> {
        use windows::Win32::Devices::Display::{GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR, PHYSICAL_MONITOR};
        use windows::Win32::Foundation::POINT;
        use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTOPRIMARY};
        unsafe {
            let hm = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            let mut n = 0u32;
            if GetNumberOfPhysicalMonitorsFromHMONITOR(hm, &mut n).is_err() || n == 0 {
                return vec![];
            }
            let mut v = vec![PHYSICAL_MONITOR::default(); n as usize];
            if GetPhysicalMonitorsFromHMONITOR(hm, &mut v).is_err() {
                return vec![];
            }
            v
        }
    }

    fn powershell(cmd: &str) -> Option<String> {
        use std::os::windows::process::CommandExt;
        let o = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", cmd]).creation_flags(0x0800_0000).output().ok()?;
        o.status.success().then(|| String::from_utf8_lossy(&o.stdout).trim().to_string())
    }

    pub fn brilho() -> Option<u32> {
        use windows::Win32::Devices::Display::{DestroyPhysicalMonitors, GetMonitorBrightness};
        let ms = monitores();
        let mut achado = None;
        for m in &ms {
            let (mut a, mut c, mut b) = (0u32, 0u32, 0u32);
            if unsafe { GetMonitorBrightness(m.hPhysicalMonitor, &mut a, &mut c, &mut b) } != 0 && b > a {
                achado = Some(((c - a) * 100) / (b - a));
                break;
            }
        }
        if !ms.is_empty() {
            let _ = unsafe { DestroyPhysicalMonitors(&ms) };
        }
        achado.or_else(|| powershell("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness")?.parse().ok())
    }

    pub fn definir_brilho(v: u32) {
        use windows::Win32::Devices::Display::{DestroyPhysicalMonitors, GetMonitorBrightness, SetMonitorBrightness};
        let v = v.min(100);
        let ms = monitores();
        let mut feito = false;
        for m in &ms {
            let (mut a, mut c, mut b) = (0u32, 0u32, 0u32);
            if unsafe { GetMonitorBrightness(m.hPhysicalMonitor, &mut a, &mut c, &mut b) } != 0 && b > a {
                feito |= unsafe { SetMonitorBrightness(m.hPhysicalMonitor, a + (b - a) * v / 100) } != 0;
            }
        }
        if !ms.is_empty() {
            let _ = unsafe { DestroyPhysicalMonitors(&ms) };
        }
        if !feito {
            let _ = powershell(&format!("Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{{Timeout=1;Brightness={v}}} | Out-Null"));
        }
    }

    /* ---------- conexão: cabo e Wi-Fi ---------- */
    pub fn conexao() -> Conexao {
        use windows::Networking::Connectivity::NetworkInformation;
        let mut c = Conexao::default();
        let Ok(perfis) = NetworkInformation::GetConnectionProfiles() else { return c };
        for p in perfis {
            // 0 nenhuma, 1 só a rede local, 2 internet limitada, 3 internet
            let nivel = p.GetNetworkConnectivityLevel().map(|n| n.0).unwrap_or(0);
            if nivel == 0 {
                continue;
            }
            if p.IsWlanConnectionProfile().unwrap_or(false) {
                c.wifi = true;
            } else if p.IsWwanConnectionProfile().unwrap_or(false) {
                continue;
            } else if nivel >= 2 && p.NetworkAdapter().and_then(|a| a.IanaInterfaceType()).unwrap_or(0) == 6 {
                // cabo de rede (as placas virtuais costumam ficar só na rede local, sem internet)
                c.cabo = true;
            }
        }
        c
    }

    /* ---------- bateria ---------- */
    pub fn bateria() -> Option<Bateria> {
        use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
        let mut s = SYSTEM_POWER_STATUS::default();
        unsafe { GetSystemPowerStatus(&mut s).ok()? };
        if s.BatteryFlag & 128 != 0 || s.BatteryFlag == 255 || s.BatteryLifePercent > 100 {
            return None;
        }
        let tomada = s.ACLineStatus == 1;
        Some(Bateria { pct: s.BatteryLifePercent, tomada, minutos: if !tomada && s.BatteryLifeTime != u32::MAX { Some(s.BatteryLifeTime / 60) } else { None }, economia: s.SystemStatusFlag == 1 })
    }
}

#[cfg(windows)]
pub use w::{bateria, conexao, brilho, conectar, definir_brilho, definir_mudo, definir_radio, definir_saida, definir_volume, desconectar, radios, redes, som};

#[cfg(not(windows))]
mod fora {
    use super::*;
    pub fn som() -> Som {
        Som::default()
    }
    pub fn definir_volume(_v: u32) {}
    pub fn definir_mudo(_m: bool) {}
    pub fn definir_saida(_id: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn radios() -> Radios {
        Radios::default()
    }
    pub fn definir_radio(_t: &str, _l: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn redes(_p: bool) -> Vec<Rede> {
        vec![]
    }
    pub fn conectar(_n: &str, _s: Option<String>) -> Result<(), String> {
        Ok(())
    }
    pub fn desconectar() {}
    pub fn brilho() -> Option<u32> {
        None
    }
    pub fn definir_brilho(_v: u32) {}
    pub fn bateria() -> Option<Bateria> {
        None
    }
    pub fn conexao() -> Conexao {
        Conexao::default()
    }
}
#[cfg(not(windows))]
pub use fora::*;
