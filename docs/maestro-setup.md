# Maestro E2E — Yacu

Date : 15 décembre 2026
Prochaine étape du plan : E2E Maestro après Sentry (P3-2).

---

## 1. Installation de Maestro

### macOS

```bash
brew tap mobile-dev-inc/tap
brew install maestro
```

### Linux

```bash
curl -fsSL "https://get.maestro.mobile.dev" | bash
export PATH="$PATH:$HOME/.maestro/bin"
```

### Windows

Le script d'installation officiel est un script bash. Sur Windows, utilise WSL ou Git Bash, pas PowerShell directement.

```bash
curl -fsSL "https://get.maestro.mobile.dev" | bash
export PATH="$PATH:$HOME/.maestro/bin"
```

Java doit être installé et disponible dans le `PATH` avant de lancer l'installation.

Vérifier l'installation :

```bash
maestro --version
```

***

## 2. Prérequis pour exécuter les flows

### Appareil

- **Android** : un émulateur ou un appareil physique connecté (`adb devices`).
- **iOS** : un simulateur ou un appareil physique (Mac + Xcode requis).
- L'application Yacu doit être installée (build de développement ou preview).

### Variables d'environnement

Les flows utilisent des comptes de test et une conversation existante.
Créer un fichier `.env.maestro` à la racine du projet. Ce fichier ne doit jamais être commité.

```env
TEST_USER_A_EMAIL=test-a@yacu.local
TEST_USER_A_PASSWORD=<mot-de-passe-local>
TEST_USER_A_USERNAME=testuser_a
TEST_USER_A_DISPLAY_NAME=Test A

TEST_USER_B_EMAIL=test-b@yacu.local
TEST_USER_B_PASSWORD=<mot-de-passe-local>
TEST_USER_B_USERNAME=testuser_b
TEST_USER_B_DISPLAY_NAME=Test B

TEST_CONVERSATION_ID=00000000-0000-0000-0000-000000000000
```

Ajoute le fichier au `.gitignore` à la racine du projet :

```gitignore
.env.maestro
```

Vérifie qu'il est bien ignoré :

```bash
git check-ignore -v .env.maestro
```

Puis lancer les flows avec :

```bash
maestro test maestro/flows/auth-login.yaml \
  -e TEST_USER_A_EMAIL=$TEST_USER_A_EMAIL \
  -e TEST_USER_A_PASSWORD=$TEST_USER_A_PASSWORD
```

Ou en injectant toutes les variables du fichier `.env.maestro` :

```bash
maestro test maestro/flows/auth-login.yaml --env-var-file .env.maestro
```

***

## 3. Structure des flows

```text
maestro/
├── config.yaml              # appId et variables non sensibles
├── utils/
│   ├── login.yaml           # flow réutilisable de connexion
│   └── logout.yaml          # flow réutilisable de déconnexion
└── flows/
    ├── auth-login.yaml      # connexion compte existant
    ├── chat-send-message.yaml
    ├── chat-reply-private.yaml
    ├── call-incoming.yaml
    └── friendship-flow.yaml
```

`config.yaml` ne doit contenir aucun mot de passe. Les identifiants viennent de `.env.maestro` ou de `--env-var`.

***

## 4. Lancer un flow

### Connexion

```bash
maestro test maestro/flows/auth-login.yaml --env-var-file .env.maestro
```

### Envoi/réception de message

```bash
maestro test maestro/flows/chat-send-message.yaml --env-var-file .env.maestro
```

### Réponse à un message en privé

```bash
maestro test maestro/flows/chat-reply-private.yaml --env-var-file .env.maestro
```

### Appel entrant

Nécessite **deux appareils**.

```bash
# Terminal 1 — appareil A (appelant)
maestro test maestro/flows/call-incoming.yaml \
  --device <device-id-A> \
  --env-var-file .env.maestro

# Terminal 2 — appareil B (destinataire)
maestro test maestro/flows/call-incoming.yaml \
  --device <device-id-B> \
  --env-var-file .env.maestro
```

Pour une orchestration automatique, utiliser Maestro Cloud ou synchroniser manuellement les deux flows.

### Amitiés

```bash
maestro test maestro/flows/friendship-flow.yaml --env-var-file .env.maestro
```

***

## 5. Lancer tous les flows localement

```bash
maestro test maestro/flows --env-var-file .env.maestro
```

Maestro exécutera les fichiers `.yaml` du dossier `flows` séquentiellement.

***

## 6. Interpréter les résultats

### Sortie standard

Maestro affiche un rapport texte à la fin :

```text
[Passed] auth-login (15s)
[Passed] chat-send-message (28s)
[Passed] friendship-flow (42s)
[Failed] call-incoming (2m 10s)
```

### Rapport HTML / vidéo

```bash
maestro test maestro/flows --format junit --output maestro-report.xml
```

Pour capturer une vidéo de chaque exécution :

```bash
maestro test maestro/flows/ --record
```

### Échec courant : `assertVisible` non satisfait

- Vérifier l'ID ou le texte exact de l'élément dans l'app React Native.
- Utiliser `maestro studio` pour inspecter la hiérarchie UI en direct.
- Augmenter le timeout si l'appareil est lent :

```yaml
- assertVisible:
    text: "Conversations"
    timeout: 20000
```

### Échec courant : push notification non reçue

- Vérifier que FCM est configuré (`google-services.json` présent dans le build).
- Vérifier que les comptes de test ont bien les tokens push en base.
- Lancer le flow avec l'app en arrière-plan pour tester les notifications.

***

## 7. Intégration CI (optionnel)

Ajouter une étape GitHub Actions dans `.github/workflows/ci.yml` une fois les flows stabilisés localement :

```yaml
- name: Maestro E2E
  uses: mobile-dev-inc/action-maestro-cloud@v1
  with:
    api-key: ${{ secrets.MAESTRO_CLOUD_API_KEY }}
    app-file: app-release.apk
    workspace: maestro
```

Pour l'instant, les tests Maestro restent **locaux** et ne bloquent pas la CI.

***

## 8. Points de vigilance

- Les flows utilisent des `id` et des textes en français. Si la langue de l'appareil est différente, ajuster les assertions.
- Les flows d'appel et de chat nécessitent des comptes avec une conversation préexistante.
- Le flow d'appel est le plus fragile : il dépend du timing réseau, des permissions microphone, et de l'état de l'écran (verrouillé ou non).
- Avant de lancer `friendship-flow.yaml`, s'assurer que A et B ne sont pas déjà amis.
- Ne jamais commiter `.env.maestro`. Les identifiants doivent rester locaux ou dans les secrets CI.

