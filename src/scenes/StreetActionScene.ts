import Phaser from 'phaser';

/**
 * StreetActionScene
 *
 * Escena táctica cenital (estilo GTA 2 + Cyberdogs).
 * Por ahora es una escena mínima de arranque: no contiene mecánicas de juego,
 * jugador ni enemigos. Sirve como punto de entrada registrado en `main.ts`.
 */
export class StreetActionScene extends Phaser.Scene {
  constructor() {
    super({ key: 'StreetActionScene' });
  }

  create(): void {
    const { width, height } = this.scale;

    this.add
      .text(width / 2, height / 2, 'NEO-DISTRICT CONQUEST', {
        fontFamily: 'monospace',
        fontSize: '42px',
        color: '#22d3ee',
        align: 'center',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, height / 2 + 48, 'StreetActionScene', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: '#64748b',
        align: 'center',
      })
      .setOrigin(0.5);
  }
}
