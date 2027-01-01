import RAPIER from '@dimforge/rapier3d-compat';
import type { CarSpec } from '../car/carSpec.ts';
import { quatFromYaw, v3Cross, v3Add, v3Sub, type Quat, type Vec3 } from '../math/vec3.ts';
import type { StageData } from '../stage/stageGenerator.ts';
import { makeUniformSurface, SurfaceId } from '../stage/surface.ts';
import type { ChassisQuery, RaycastHit } from './types.ts';

let rapierInitPromise: Promise<void> | null = null;

export async function ensureRapierInitialized(): Promise<void> {
  if (rapierInitPromise === null) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
}

export interface PhysicsWorldHandle {
  readonly world: RAPIER.World;
  readonly chassisBody: RAPIER.RigidBody;
  readonly query: ChassisQuery;
  step(dt: number): void;
  setChassisPose(position: Vec3, rotation: Quat, linVel?: Vec3, angVel?: Vec3): void;
  castStaticRay(origin: Vec3, dir: Vec3, maxDist: number): RaycastHit;
  dispose(): void;
}

export function createPhysicsWorld(
  stage: StageData,
  spec: CarSpec,
  spawnPosition: Vec3,
  spawnYawRad: number,
  fixedDt = 1 / 120,
): PhysicsWorldHandle {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = fixedDt;

  // Macro terrain heightfield (column-major heights, row -> X, col -> Z).
  const hfDesc = RAPIER.ColliderDesc.heightfield(
    stage.heightfieldSize - 1,
    stage.heightfieldSize - 1,
    stage.heights,
    { x: stage.worldSize, y: 1.0, z: stage.worldSize },
  );
  hfDesc.setFriction(0.8);
  hfDesc.setRestitution(0.0);
  const hfBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(hfDesc, hfBody);

  // High-resolution road ribbon trimesh collider (CCW +Y outward normals).
  if (stage.roadRibbon !== null) {
    const triDesc = RAPIER.ColliderDesc.trimesh(
      stage.roadRibbon.positions,
      stage.roadRibbon.indices,
      RAPIER.TriMeshFlags.ORIENTED,
    );
    triDesc.setFriction(0.8);
    triDesc.setRestitution(0.0);
    const roadBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(triDesc, roadBody);
  }

  // Explicit wooden bridge deck slab collider spanning over depressed stream bed.
  let bridgeHandle: number | null = null;
  if (stage.bridgeDeck !== null) {
    const b = stage.bridgeDeck;
    const bridgeBodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(b.center.x, b.center.y, b.center.z)
      .setRotation(quatFromYaw(b.yawRad));
    const bridgeBody = world.createRigidBody(bridgeBodyDesc);
    const bridgeColDesc = RAPIER.ColliderDesc.cuboid(
      b.width * 0.5,
      b.thickness * 0.5,
      b.length * 0.5,
    );
    bridgeColDesc.setFriction(0.8);
    bridgeColDesc.setRestitution(0.0);
    const bridgeCollider = world.createCollider(bridgeColDesc, bridgeBody);
    bridgeHandle = bridgeCollider.handle;
  }

  // Chassis dynamic rigid body with exact mass, CoM, and principal inertia.
  const spawnRot = quatFromYaw(spawnYawRad);
  const chassisDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawnPosition.x, spawnPosition.y, spawnPosition.z)
    .setRotation(spawnRot)
    .setCanSleep(false)
    .setLinearDamping(0.0)
    .setAngularDamping(0.02)
    .setAdditionalMassProperties(
      spec.massKg,
      spec.comLocal,
      spec.inertiaKgM2,
      { x: 0, y: 0, z: 0, w: 1 },
    );
  const chassisBody = world.createRigidBody(chassisDesc);

  const hullCoords = new Float32Array(spec.chassisHullPoints.length * 3);
  for (let i = 0; i < spec.chassisHullPoints.length; i += 1) {
    const p = spec.chassisHullPoints[i]!;
    hullCoords[i * 3] = p.x;
    hullCoords[i * 3 + 1] = p.y;
    hullCoords[i * 3 + 2] = p.z;
  }
  const hullDesc = RAPIER.ColliderDesc.convexHull(hullCoords);
  if (hullDesc === null) {
    throw new Error('Failed to build chassis convex hull collider from CAR_SPEC.');
  }
  // Zero density so total mass properties equal exact additionalMassProperties above.
  hullDesc.setDensity(0);
  hullDesc.setFriction(0.35);
  hullDesc.setRestitution(0.05);
  world.createCollider(hullDesc, chassisBody);

  // Sync newly added static colliders into Rapier's broadphase query pipeline before first raycast.
  world.timestep = 0;
  world.step();
  world.timestep = fixedDt;

  const noHitSurface = makeUniformSurface(SurfaceId.ForestFloor);
  const deckSurface = makeUniformSurface(SurfaceId.PackedGravel);

  const castStaticRay = (origin: Vec3, dir: Vec3, maxDist: number): RaycastHit => {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = world.castRayAndGetNormal(
      ray,
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      chassisBody,
    );
    if (hit === null) {
      return {
        hit: false,
        distance: maxDist,
        point: { x: 0, y: 0, z: 0 },
        normal: { x: 0, y: 1, z: 0 },
        surface: noHitSurface,
        isRigidDeck: false,
      };
    }
    const d = hit.timeOfImpact;
    const pt: Vec3 = {
      x: origin.x + dir.x * d,
      y: origin.y + dir.y * d,
      z: origin.z + dir.z * d,
    };
    const isRigidDeck = bridgeHandle !== null && hit.collider.handle === bridgeHandle;
    return {
      hit: true,
      distance: d,
      point: pt,
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      surface: isRigidDeck ? deckSurface : stage.sampleSurface(pt.x, pt.z),
      isRigidDeck,
    };
  };

  const query: ChassisQuery = {
    get position(): Vec3 {
      const t = chassisBody.translation();
      return { x: t.x, y: t.y, z: t.z };
    },
    get rotation(): Quat {
      const r = chassisBody.rotation();
      return { x: r.x, y: r.y, z: r.z, w: r.w };
    },
    get linearVelocity(): Vec3 {
      const v = chassisBody.linvel();
      return { x: v.x, y: v.y, z: v.z };
    },
    get angularVelocity(): Vec3 {
      const w = chassisBody.angvel();
      return { x: w.x, y: w.y, z: w.z };
    },
    pointVelocity(worldPoint: Vec3): Vec3 {
      const com = chassisBody.worldCom();
      const v = chassisBody.linvel();
      const w = chassisBody.angvel();
      const r = v3Sub(worldPoint, { x: com.x, y: com.y, z: com.z });
      return v3Add({ x: v.x, y: v.y, z: v.z }, v3Cross({ x: w.x, y: w.y, z: w.z }, r));
    },
    castWheelRay: castStaticRay,
    applyForceAtPoint(force: Vec3, worldPoint: Vec3): void {
      chassisBody.addForceAtPoint(force, worldPoint, true);
    },
    applyForce(force: Vec3): void {
      chassisBody.addForce(force, true);
    },
    applyTorque(torque: Vec3): void {
      chassisBody.addTorque(torque, true);
    },
  };

  const step = (dt: number): void => {
    world.timestep = dt;
    world.step();
    chassisBody.resetForces(true);
    chassisBody.resetTorques(true);
  };

  const setChassisPose = (
    position: Vec3,
    rotation: Quat,
    linVel: Vec3 = { x: 0, y: 0, z: 0 },
    angVel: Vec3 = { x: 0, y: 0, z: 0 },
  ): void => {
    chassisBody.setTranslation(position, true);
    chassisBody.setRotation(rotation, true);
    chassisBody.setLinvel(linVel, true);
    chassisBody.setAngvel(angVel, true);
    chassisBody.resetForces(true);
    chassisBody.resetTorques(true);
  };

  const dispose = (): void => {
    world.free();
  };

  return {
    world,
    chassisBody,
    query,
    step,
    setChassisPose,
    castStaticRay,
    dispose,
  };
}
