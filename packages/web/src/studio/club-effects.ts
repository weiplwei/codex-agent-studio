import { PING_TABLE, getClubRoomById, getBilliardsShotState, getPingPongRallyState, type ClubMatchState } from './recreation-club.js';

export function renderClubForegroundEffects(
  ctx: CanvasRenderingContext2D,
  state: ClubMatchState,
  nowMs: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  const esRm = state.rooms['b1-esports'];
  const seats = getClubRoomById('b1-esports')!.slots;
  for (const [index, key] of [esRm.leftKey, esRm.rightKey].entries()) {
    if (!key) continue;
    const { x, y } = seats[index];
    const monitorX = index === 0 ? 268 : 690;
    const pulse = reducedMotion ? 0.24 : 0.24 + 0.1 * Math.sin(nowMs * 0.006 + x);
    const glow = ctx.createRadialGradient(monitorX, 380, 6, x, 405, 90);
    glow.addColorStop(0, `rgba(133, 225, 255, ${pulse})`);
    glow.addColorStop(1, 'rgba(179, 131, 250, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 106, y - 148, 212, 210);
    if (!reducedMotion) {
      ctx.font = 'bold 16px serif';
      ctx.fillStyle = '#fffaab';
      ctx.fillText('✦', monitorX, 417 - (nowMs * .023 % 27));
    }
  }

  // 2. Ping-Pong FX: 1v1 Cross-Table Rally (only when both sides exist) or Solo Vertical Juggle
  const ppRm = state.rooms['b1-pingpong'];
  const ppHasPair = Boolean(ppRm.leftKey && ppRm.rightKey);
  if (ppHasPair) {
    const rally = getPingPongRallyState(nowMs, reducedMotion);

    const drawPaddle = (px: number, py: number, isLeftSide: boolean, swing: number, bladeColor: string) => {
      ctx.save();
      ctx.translate(px, py);
      const angle = isLeftSide ? 0.55 - swing * 1.1 : -0.55 + swing * 1.1;
      ctx.rotate(angle);
      // Handle
      ctx.fillStyle = '#C98A5B';
      ctx.strokeStyle = '#4A2F20';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-2.5, 4, 5, 11);
      ctx.strokeRect(-2.5, 4, 5, 11);
      // Rubber paddle head
      ctx.fillStyle = bladeColor;
      ctx.beginPath();
      ctx.ellipse(0, -3, 7.5, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Translucent motion arc during swing
      if (swing > 0.25 && !reducedMotion) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${swing * 0.65})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(
          px,
          py - 2,
          18,
          isLeftSide ? -0.9 : Math.PI - 0.5,
          isLeftSide ? 0.5 : Math.PI + 0.9,
        );
        ctx.stroke();
        ctx.restore();
      }
    };

    const { left, right, contact, surface } = PING_TABLE;
    drawPaddle(left - 8 + rally.leftSwing * 8, contact + 6, true, rally.leftSwing, '#E05252');
    drawPaddle(right + 8 - rally.rightSwing * 8, contact + 6, false, rally.rightSwing, '#3B82F6');

    if (rally.bx >= left + 30 && rally.bx <= right - 30) {
      const heightAboveTable = Math.max(0, surface - rally.by);
      const sScale = Math.max(0.45, 1 - heightAboveTable / 65);
      ctx.fillStyle = `rgba(22, 48, 66, ${0.32 * sScale})`;
      ctx.beginPath();
      ctx.ellipse(rally.bx, surface, 6 * sScale, 2.6 * sScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bounce ripple ring on painted tabletop
    if (rally.isBounceFlash) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(rally.bounceX, surface, 9, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Motion smear dots
    rally.trail.forEach((tr, idx) => {
      ctx.fillStyle = `rgba(255, 249, 226, ${0.42 - idx * 0.14})`;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 4 - idx * 0.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Crisp animated ping-pong ball
    ctx.fillStyle = '#FFFDF0';
    ctx.strokeStyle = '#E07A5F';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(rally.bx, rally.by, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (ppRm.leftKey || ppRm.rightKey) {
    // Extreme fallback: 1 player manually stranded alone practices vertical paddle bouncing (颠球)
    const soloLeft = Boolean(ppRm.leftKey);
    const px = soloLeft ? PING_TABLE.left : PING_TABLE.right;
    const py = PING_TABLE.contact + 6;
    const bladeColor = soloLeft ? '#E05252' : '#3B82F6';
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(soloLeft ? 1.15 : -1.15);
    ctx.fillStyle = '#C98A5B';
    ctx.strokeStyle = '#4A2F20';
    ctx.lineWidth = 1.4;
    ctx.fillRect(-2.5, 4, 5, 11);
    ctx.strokeRect(-2.5, 4, 5, 11);
    ctx.fillStyle = bladeColor;
    ctx.beginPath();
    ctx.ellipse(0, -3, 7.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const bounceY = py - 12 - (reducedMotion ? 10 : Math.abs(Math.sin(nowMs * 0.0075)) * 22);
    ctx.fillStyle = '#FFFDF0';
    ctx.strokeStyle = '#E07A5F';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, bounceY, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 3. Billiards FX: Felt-Locked Cue/Target Balls + Cue Stick Aim/Thrust + Pocket Sink
  const blRm = state.rooms['b1-billiards'];
  if (blRm.leftKey || blRm.rightKey) {
    const shot = getBilliardsShotState(
      nowMs,
      Boolean(blRm.leftKey),
      Boolean(blRm.rightKey),
      reducedMotion,
    );

    // Dotted white aim line during aim
    if (shot.isAim) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(shot.cueBallX, shot.cueBallY);
      ctx.lineTo(shot.objBallX, shot.objBallY);
      ctx.stroke();
      ctx.restore();
    }

    // Cue ball shadow + ball
    ctx.fillStyle = 'rgba(18, 52, 34, 0.35)';
    ctx.beginPath();
    ctx.ellipse(shot.cueBallX, shot.cueBallY + 3, 4.6, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#2D221C';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(shot.cueBallX, shot.cueBallY, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Target ball + shadow (slides into corner pocket)
    if (shot.objRadius > 0.6) {
      ctx.fillStyle = 'rgba(18, 52, 34, 0.35)';
      ctx.beginPath();
      ctx.ellipse(shot.objBallX, shot.objBallY + 3, shot.objRadius, shot.objRadius * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E05252';
      ctx.strokeStyle = '#2D221C';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(shot.objBallX, shot.objBallY, shot.objRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Tapered wooden cue stick held by active shooter during aim/thrust
    if (shot.isAim || shot.isThrust) {
      const dirSign = shot.shooterSide === 'left' ? -1 : 1;
      const tipX = shot.cueStartX + dirSign * (8 + shot.cueStickPull);
      const tipY = shot.cueBallY;
      const buttX = tipX + dirSign * 105;
      const buttY = tipY + 12;

      ctx.save();
      ctx.strokeStyle = '#B87A4B';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(buttX, buttY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Blue chalk cue tip
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (shot.isImpactFlash && !reducedMotion) {
      ctx.strokeStyle = '#FFF3B0';
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 6; i += 1) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(shot.cueBallX + Math.cos(a) * 5, shot.cueBallY + Math.sin(a) * 5);
        ctx.lineTo(shot.cueBallX + Math.cos(a) * 11, shot.cueBallY + Math.sin(a) * 11);
        ctx.stroke();
      }
    }
  }

  // 4. Fitness Gym FX: Scrolling Treadmill Belts + Heel Puffs + Sweat Drops + Animated Dumbbells
  const gymRm = state.rooms['b1-gym'];
  const drawBeltScroll = (
    quad: Array<[number, number]>,
    ledX: number,
    puffX: number,
    phaseOff: number,
  ) => {
    // Green active console LED
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.arc(ledX, 700, 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Clipped moving tread lines on painted dark belt
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(quad[0][0], quad[0][1]);
    for (let i = 1; i < quad.length; i += 1) ctx.lineTo(quad[i][0], quad[i][1]);
    ctx.closePath();
    ctx.clip();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 2;
    const scroll = reducedMotion ? 0 : ((nowMs * 0.045 + phaseOff) % 10);
    for (let ty = quad[0][1] + scroll; ty <= quad[2][1]; ty += 10) {
      ctx.beginPath();
      ctx.moveTo(quad[0][0] - 40, ty);
      ctx.lineTo(quad[1][0] + 40, ty);
      ctx.stroke();
    }
    ctx.restore();

    // Running heel dust puffs & cyan sweat drops
    if (!reducedMotion) {
      const puffPhase = ((nowMs * 0.008 + phaseOff) % 1);
      ctx.fillStyle = `rgba(255, 250, 240, ${0.65 * (1 - puffPhase)})`;
      ctx.beginPath();
      ctx.arc(puffX + (ledX < 1076 ? -12 : 12) * puffPhase, 797 - puffPhase * 8, 3.5 + puffPhase * 3, 0, Math.PI * 2);
      ctx.fill();

      const dropPhase = ((nowMs * 0.003 + phaseOff) % 1);
      ctx.fillStyle = `rgba(107, 184, 232, ${1 - dropPhase * 0.7})`;
      ctx.beginPath();
      ctx.arc(puffX + (ledX < 1076 ? -18 : 18), 707 + dropPhase * 16, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const lanes = getClubRoomById('b1-gym')!.slots;
  if (gymRm.leftKey) {
    drawBeltScroll([[913,768],[954,768],[941,801],[883,801]], 927, lanes[0].x, 0);
  }
  if (gymRm.rightKey) {
    drawBeltScroll([[1202,768],[1242,768],[1270,801],[1214,801]], 1225, lanes[1].x, 5);
  }
  if (gymRm.extraKeys.length > 0) {
    // Twin animated dumbbells curling in sync with yoga-mat athlete
    const curl = reducedMotion ? 0 : Math.sin(nowMs * 0.008);
    const dbY = lanes[2].y - 42 - Math.max(0, curl) * 14;
    for (const dbX of [lanes[2].x-35, lanes[2].x+35]) {
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(dbX - 6, dbY - 2, 12, 4, 2);
      ctx.fill();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.roundRect(dbX - 9, dbY - 5, 4, 10, 1.5);
      ctx.roundRect(dbX + 5, dbY - 5, 4, 10, 1.5);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
