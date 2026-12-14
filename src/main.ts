import Phaser from 'phaser';
import { MainMenuScene } from './scenes/MainMenuScene';
import { StrategyScene } from './scenes/StrategyScene';
import { StreetActionScene } from './scenes/StreetActionScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'app',
  width: window.innerWidth || 1280,
  height: window.innerHeight || 720,
  backgroundColor: '#070b14',
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scene: [MainMenuScene, StrategyScene, StreetActionScene],
};

new Phaser.Game(config);
