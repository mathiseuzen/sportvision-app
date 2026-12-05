# SportVision

Analyse en temps réel de ta posture via la caméra pour valider la forme des pompes et des squats, sur téléphone comme sur PC.
Tout tourne dans le navigateur : aucune vidéo n'est envoyée à un serveur.

**Démo : https://sportvision-app.vercel.app**

## Fonctionnalités
- Détection de pose (MediaPipe Pose Landmarker lite, GPU/WebGL) et squelette en overlay sur la vidéo
- Pompes et squats : angles articulaires, comptage de répétitions, score de forme
- Feedback en direct (cadrage, dos droit, amplitude...) et historique de séance
- Interface sombre (noir/anthracite), mobile-first

## Stack
Vite + TypeScript, `@mediapipe/tasks-vision`, site statique (pas de backend). Le modèle est dans `public/models/`.

## Lancer en local
```
npm install
npm run dev      # serveur de développement
npm run build    # type-check + build de production (dist/)
npm run preview  # prévisualise le build
npm test         # tests de la logique vision (angles, comptage, forme)
```

## Notes d'utilisation
- La caméra exige HTTPS ou `localhost` : teste en local ou sur un déploiement HTTPS.
- Filme-toi de profil, corps entier dans le cadre, caméra stable à hauteur de hanche.

## Confidentialité
Toute l'analyse se fait dans le navigateur. Aucune image ni vidéo ne quitte l'appareil.

## Limites connues
- Précision dépendante de la lumière et du cadrage ; une seule personne suivie.
- Modèle « lite » : compromis vitesse/précision.

## Licence
À définir.
