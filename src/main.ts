import Phaser from 'phaser';
import { StrategyScene } from './scenes/StrategyScene';
import { StreetActionScene } from './scenes/StreetActionScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'app',
  width: 1280,
  height: 720,
  backgroundColor: '#0b0f19',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scene: [StrategyScene, StreetActionScene],
};

new Phaser.Game(config);
