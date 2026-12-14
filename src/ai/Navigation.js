import * as THREE from 'three';
import { init, NavMeshQuery, Crowd } from 'recast-navigation';
import { generateSoloNavMesh } from 'recast-navigation/generators';

// Wegfindung mit Recast/Detour - dieselbe Bibliothek, die Unreal fuer sein NavMesh nutzt.
// Crowd = Detour-Crowd: Gegner weichen einander aus und folgen Pfaden. (UE: NavMesh + DetourCrowdAIController.)
export class Navigation {
  async build(positions, indices) {
    await init();
    const cs = 0.25, ch = 0.2;
    const { success, navMesh } = generateSoloNavMesh(positions, indices, {
      cs, ch,
      walkableSlopeAngle: 45,
      walkableHeight: Math.ceil(1.75 / ch),
      walkableClimb: Math.floor(0.38 / ch),
      walkableRadius: Math.ceil(0.4 / cs),
      maxEdgeLen: 24,
      maxSimplificationError: 1.3,
      minRegionArea: 8,
      mergeRegionArea: 20,
      maxVertsPerPoly: 6,
      detailSampleDist: 6,
      detailSampleMaxError: 1,
    });
    if (!success) throw new Error('NavMesh konnte nicht erzeugt werden');
    this.navMesh = navMesh;
    this.query = new NavMeshQuery(navMesh);
    this.crowd = new Crowd(navMesh, { maxAgents: 24, maxAgentRadius: 0.6 });
  }

  closest(p) {
    const r = this.query.findClosestPoint({ x: p.x, y: p.y, z: p.z });
    return r.success ? new THREE.Vector3(r.point.x, r.point.y, r.point.z) : null;
  }

  randomAround(p, radius) {
    const r = this.query.findRandomPointAroundCircle({ x: p.x, y: p.y, z: p.z }, radius);
    return r.success ? new THREE.Vector3(r.randomPoint.x, r.randomPoint.y, r.randomPoint.z) : null;
  }

  addAgent(pos, params) {
    const c = this.closest(pos) || pos;
    return this.crowd.addAgent({ x: c.x, y: c.y, z: c.z }, params);
  }

  update(dt) { if (this.crowd) this.crowd.update(Math.min(dt, 0.05)); }
}
