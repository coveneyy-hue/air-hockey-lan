# 🏒 Neon Air Hockey LAN

Prototype jouable d'un jeu d'air hockey multijoueur temps réel à **2 joueurs sur Android** via un serveur local **Node.js autoritaire (60 Hz + WebSocket)** et un client **HTML5 Canvas pur** (sons synthétisés Web Audio API + 4 thèmes visuels + 3 pouvoirs).

## Fonctionnalités
- **Serveur autoritaire 60 Hz** avec *sub-stepping* (6 sous-étapes/frame) pour éviter tout passage à travers le maillet.
- **Vue asymétrique** : chaque joueur joue toujours en bas de son écran et défend son but.
- **Mode Table / Spectateur** sur PC + **QR code** affiché dans la console et sur la page d'accueil.
- **3 pouvoirs temporaires** (orbe au centre de la table) :
  - **Maillet XL** (6,5 s) : maillet agrandi + frappes plus puissantes.
  - **Mur bouclier** (6,5 s) : barrière énergétique devant son propre but.
  - **Multi-rondelle** (7 s) : lance une deuxième mini-rondelle rapide + boost.
- **4 thèmes visuels** : Néon Cyber, Glace Classique, Synthwave 80s, Lave & Émeraude.
- **Effets sonores Web Audio API** (frappes, bandes, bouclier, pouvoirs, buts, victoire) + bouton muet.
- **Outils intégrés** : ping en ms en temps réel, bouton redémarrer le match, reconnexion automatique.

## Installation et lancement

```powershell
npm install
npm start
```

Par défaut, le serveur écoute sur `0.0.0.0:4040` (port modifiable via la variable `PORT`, ex. `$env:PORT=4045; npm start`).

## Pare-feu Windows (réseau Wi-Fi privé)

Exécute cette commande dans PowerShell (en Administrateur) pour autoriser le port TCP **4040** sur le profil **Privé** :

```powershell
New-NetFirewallRule -DisplayName "Neon Air Hockey LAN (TCP 4040)" -Direction Inbound -Protocol TCP -LocalPort 4040 -Action Allow -Profile Private
```

## Connexion des téléphones Android
1. Assure-toi que le PC et les deux téléphones Android sont sur le même Wi-Fi privé.
2. Lance `npm start` sur le PC.
3. Scanne le QR code affiché dans le terminal (ou sur `http://localhost:4040`) depuis chaque téléphone Android.
4. Appuie sur **Jouer (Auto)** sur les deux téléphones (et **Mode Table / Spectateur** sur le PC si souhaité).
