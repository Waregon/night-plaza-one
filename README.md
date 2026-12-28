# Night Plaza One

Adaptação pessoal em modo local para iOS do **[Nightwave Plaza](https://plaza.one)**, preservando a interface clássica estilo Windows 95/98 do projeto original, mas substituindo os recursos que dependiam de conta/servidor por persistência local no dispositivo — e com suporte a build via Linux/WSL usando `xtool`.

> **Download do `.ipa`:** disponível em [Releases](https://github.com/Waregon/night-plaza-one/releases/latest) (`Nightwave Plaza.ipa`).

---

## Créditos e Licença

Todo o projeto base, interface, identidade visual, código original e estação de rádio pertencem aos criadores originais:

- **Criador original:** **Alexander Morozov**
- **Frontend Web / Mobile WebView:** [nightwaveplaza/plaza](https://github.com/nightwaveplaza/plaza) — *MIT License, Copyright (c) 2014–2023 Alexander Morozov*
- **Cliente iOS:** [nightwaveplaza/app-ios](https://github.com/nightwaveplaza/app-ios) — *MIT License, Copyright (c) 2026 Alexander Morozov*
- **Rádio oficial:** [https://plaza.one](https://plaza.one)

Os arquivos `LICENSE` originais foram preservados em `LICENSE`, `plaza-web/LICENSE` e `app-ios/LICENSE`.  
Este repositório é uma adaptação pessoal independente e não é afiliado nem endossado oficialmente pelo Nightwave Plaza.

---

## Estrutura do Repositório

```text
night-plaza-one/
├── plaza-web/   # Frontend Vue 3 + Vite + TypeScript (target mobile/webview adaptado)
├── app-ios/     # Wrapper nativo iOS (Swift / UIKit / WKWebView / AVPlayer + xtool)
├── LICENSE      # Licença MIT preservando os direitos de Alexander Morozov
└── README.md
```

---

## Principais Alterações em Relação ao Original

### `plaza-web/` (Target `mobile` em modo local)

O target `web` original foi preservado intacto — o adaptador local é ativado apenas em `src/mobile/platform.ts`.

- **Camada de persistência local (`src/mobile/local/`)**:
  - `localStore.ts`: armazena dados no `localStorage` do dispositivo (`npo_*`).
  - `localApiAdapter.ts`: intercepta as chamadas Axios via `setApiAdapter()` em `src/app/api/index.ts`.
  - `backgroundsFallback.json`: snapshot offline (33 KB) dos 83 fundos animados oficiais.
- **Perfil local (single-user)**:
  - Sessão local criada automaticamente na primeira abertura (sem login, cadastro, senha ou CAPTCHA remoto).
  - `WindowUser.vue`: oculta o botão de *Logout* no modo local (`features.localProfile`).
  - `WindowUserProfileEdit.vue`: permite editar o nome de usuário local sem exigir senha/e-mail e oculta a aba de senha/exclusão remota de conta.
- **Favoritos, reações, histórico e rankings 100% locais**:
  - **Reações por música** (`src/app/composables/useReactions.ts`): mapa `npo_reactions` por faixa, mantendo os 3 estados (cinza, coração, estrela) e contador local honesto (`0` ou `1`).
  - **Favoritos**: IDs numéricos distintos de `song_id`, paginação, exclusão em lote e **exportação local em CSV** (`night-plaza-favorites.csv` em `WindowUserFavoritesExport.vue`).
  - **Histórico** (`WindowHistory.vue`): registro com deduplicação de reconexão consecutiva (até 500 itens) e chave única `${played_at}-${song.id}` para exibir repetições reais como novas entradas.
  - **Rankings pessoais** (`Overtime`, `Monthly`, `Weekly`): calculados a partir do seu histórico e reações locais.
  - **Notícias**: exibe aviso informativo local ao abrir manualmente, sem popup automático na inicialização.
- **Fundos e metadados públicos somente-leitura**:
  - **83 fundos animados** carregados de `https://api.plaza.one/v2/backgrounds` com cache em `localStorage` e fallback offline embutido (`backgroundsFallback.json`), mantendo botões anterior/próximo, aleatório, preview CRT e cache nativo de MP4.
  - **12 wallpapers estáticos** embutidos e modo **cor sólida** preservados.
  - Enriquecimento não-bloqueante de **capa, álbum, duração, progresso e preview de 30s** via `https://api.plaza.one/v2/status` (somente leitura, sem login), mantendo fallback para os metadados ID3 caso offline.
- **Startup sem depender de WebSocket remoto**:
  - Estado inicial local imediato em `src/mobile/platform.ts` evita que a tela fique presa em `Win.LOADING` sem `VITE_REVERB_APP_ID`.

### `app-ios/` (Build Linux/WSL com `xtool` + ponte ID3)

- `NightwavePlaza/Services/PlayerService.swift`:
  - Adicionado `StreamMetadata` (`@Published currentMetadata`) emitido diretamente a partir das tags HLS `id3/TIT2` e `id3/TPE1`, atualizando a tela de bloqueio imediatamente sem depender de `api.plaza.one/status`.
- `NightwavePlaza/MainViewController.swift`:
  - Inscreve-se em `playerService.$currentMetadata` e emite o evento `player:metadata` para a `WKWebView` (tanto em mudanças de faixa quanto em `onReady()`).
- `NightwavePlaza/SceneDelegate.swift`:
  - Cria `UIWindow` e `MainViewController()` programaticamente (sem storyboards) para compatibilidade com build fora do Xcode.
- `NightwavePlaza/Info.plist` & `NightwavePlaza.xcodeproj/project.pbxproj`:
  - Substituído `LaunchScreen.storyboard` por `UILaunchScreen` (`BackgroundTeal` + `SplashLogo`) e removidas as referências de `LaunchScreen.storyboard` / `Web.storyboard` do projeto para build Linux com `xtool`.
- `NightwavePlaza/Services/LocalWebServer.swift`:
  - Adicionado suporte ao MIME type `gif` (`image/gif`).
- `xtool.yml`:
  - Configuração mínima (`version: 1`) para empacotamento `.ipa` via `xtool`.

---

## Arquivos Excluídos do Repositório

Não são versionados por segurança, tamanho ou por serem artefatos gerados:
- `.env` e `AppConfig.xcconfig`
- `node_modules/`, `dist-mobile/`, `app-ios/NightwavePlaza/WebApp/assets/` e `app-ios/NightwavePlaza/WebApp/index.html`
- `*.ipa`, `xtool/.xtool-tmp/`, `.bsp/`, `*.bak` e downloads locais (`Xcode_*.xip`, AppImages)

O `.ipa` pronto para instalação está anexado na seção **[Releases](https://github.com/Waregon/night-plaza-one/releases/latest)**.

---

## Como Compilar (Linux / WSL + `xtool`)

### 1. Gerar o bundle mobile (`plaza-web`)

```bash
cd plaza-web
cp .env.example .env
yarn install
yarn typecheck
VITE_BUILD_PATH=dist-mobile yarn build:mobile
```

### 2. Sincronizar o bundle no app iOS e gerar o `.ipa`

```bash
rm -rf app-ios/NightwavePlaza/WebApp/assets app-ios/NightwavePlaza/WebApp/index.html
cp -r plaza-web/dist-mobile/index.html plaza-web/dist-mobile/assets app-ios/NightwavePlaza/WebApp/

cd app-ios
echo "SENTRY_DSN =" > AppConfig.xcconfig
xtool dev build --ipa
```

O arquivo gerado ficará em `app-ios/xtool/Nightwave Plaza.ipa`.

*(No macOS com Xcode também é possível compilar normalmente a partir de `app-ios/NightwavePlaza.xcodeproj` após criar `AppConfig.xcconfig`.)*

---

## English Summary

**Night Plaza One** is a personal local-mode iOS adaptation of **[Nightwave Plaza](https://plaza.one)**, originally created by **Alexander Morozov** under the MIT License ([`nightwaveplaza/plaza`](https://github.com/nightwaveplaza/plaza) and [`nightwaveplaza/app-ios`](https://github.com/nightwaveplaza/app-ios)).  
It preserves the original Win95/98 UI while storing profile, per-track reactions, favorites (with CSV export), play history, and personal ratings locally on device, keeps all 83 animated backgrounds (with offline fallback) and read-only live track metadata enrichment, emits native HLS ID3 tags (`TIT2`/`TPE1`) to the WKWebView, and builds on WSL/Linux via `xtool`. Prebuilt `.ipa` available in [Releases](https://github.com/Waregon/night-plaza-one/releases/latest).
