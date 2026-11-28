// Built-in WorkAdventure Woka & Companion texture catalog (extracted from play/src/pusher/data)
export const BUILTIN_WOKA_TEXTURES = {
  male1: 'resources/characters/pipoya/Male 01-1.png',
  male2: 'resources/characters/pipoya/Male 02-2.png',
  male3: 'resources/characters/pipoya/Male 03-4.png',
  male4: 'resources/characters/pipoya/Male 09-1.png',
  male5: 'resources/characters/pipoya/Male 10-3.png',
  male6: 'resources/characters/pipoya/Male 17-2.png',
  male7: 'resources/characters/pipoya/Male 18-1.png',
  male8: 'resources/characters/pipoya/Male 16-4.png',
  male9: 'resources/characters/pipoya/Male 07-2.png',
  male10: 'resources/characters/pipoya/Male 05-3.png',
  male11: 'resources/characters/pipoya/Teacher male 02.png',
  male12: 'resources/characters/pipoya/su4 Student male 12.png',
  female1: 'resources/characters/pipoya/Female 01-1.png',
  female2: 'resources/characters/pipoya/Female 02-2.png',
  female3: 'resources/characters/pipoya/Female 03-4.png',
  female4: 'resources/characters/pipoya/Female 09-1.png',
  female5: 'resources/characters/pipoya/Female 10-3.png',
  female6: 'resources/characters/pipoya/Female 17-2.png',
  female7: 'resources/characters/pipoya/Female 18-1.png',
  female8: 'resources/characters/pipoya/Female 16-4.png',
  female9: 'resources/characters/pipoya/Female 07-2.png',
  female10: 'resources/characters/pipoya/Female 05-3.png',
  female11: 'resources/characters/pipoya/Teacher fmale 02.png',
  female12: 'resources/characters/pipoya/su4 Student fmale 12.png',
  clothes_pride_shirt: 'resources/customisation/character_clothes/pride_shirt.png',
  clothes_black_hoodie: 'resources/customisation/character_clothes/black_hoodie.png',
  clothes_white_hoodie: 'resources/customisation/character_clothes/white_hoodie.png',
  clothes_engelbert: 'resources/customisation/character_clothes/engelbert.png',
  tinfoil_hat1: 'resources/customisation/character_hats/tinfoil_hat1.png',
  accessory_mate_bottle: 'resources/customisation/character_accessories/mate_bottle1.png',
  accessory_mask: 'resources/customisation/character_accessories/mask.png'
};

for (let i = 1; i <= 33; i++) {
  BUILTIN_WOKA_TEXTURES[`body${i}`] = `resources/customisation/character_color/character_color${i - 1}.png`;
}
for (let i = 1; i <= 30; i++) {
  BUILTIN_WOKA_TEXTURES[`eyes${i}`] = `resources/customisation/character_eyes/character_eyes${i}.png`;
}
for (let i = 1; i <= 74; i++) {
  BUILTIN_WOKA_TEXTURES[`hair${i}`] = `resources/customisation/character_hairs/character_hairs${i - 1}.png`;
}
for (let i = 1; i <= 70; i++) {
  BUILTIN_WOKA_TEXTURES[`clothes${i}`] = `resources/customisation/character_clothes/character_clothes${i - 1}.png`;
}
for (let i = 1; i <= 26; i++) {
  BUILTIN_WOKA_TEXTURES[`hat${i}`] = `resources/customisation/character_hats/character_hats${i}.png`;
}
for (let i = 1; i <= 32; i++) {
  BUILTIN_WOKA_TEXTURES[`accessory${i}`] = `resources/customisation/character_accessories/character_accessories${i}.png`;
}

export const BUILTIN_COMPANION_TEXTURES = {
  dog1: 'resources/characters/pipoya/Dog 01-1.png',
  dog2: 'resources/characters/pipoya/Dog 01-2.png',
  dog3: 'resources/characters/pipoya/Dog 01-3.png',
  cat1: 'resources/characters/pipoya/Cat 01-1.png',
  cat2: 'resources/characters/pipoya/Cat 01-2.png',
  cat3: 'resources/characters/pipoya/Cat 01-3.png'
};
