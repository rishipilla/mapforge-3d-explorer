import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { BuildingDetailSet, DetailTransform } from "@/architecture/buildingGeometry";
import { getSharedDetailMaterials } from "@/materials/buildingMaterials";
import type { TimeOfDay, DetailQuality } from "@/state/environmentStore";

export interface BuildingDetailEntry {
  buildingId: string;
  worldCenter: THREE.Vector3;
  boundingRadius: number;
  details: BuildingDetailSet;
}

const MAX_INSTANCES_PER_BUCKET = 22000;

function applyInstances(
  mesh: THREE.InstancedMesh | null,
  transforms: DetailTransform[],
  dummy: THREE.Object3D
) {
  if (!mesh) return;
  const count = Math.min(transforms.length, MAX_INSTANCES_PER_BUCKET);
  mesh.count = count;
  for (let i = 0; i < count; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.rotX ?? 0, t.rotY, 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/**
 * Renders all façade windows, frames, balconies, sunshades, fins, and rooftop props
 * across the entire city using distance-aware LOD + GPU InstancedMesh batches.
 */
export function InstancedCityDetails({
  entries,
  hiddenBuildingId,
  timeOfDay,
  detailQuality,
}: {
  entries: BuildingDetailEntry[];
  hiddenBuildingId: string | null;
  timeOfDay: TimeOfDay;
  detailQuality: DetailQuality;
}) {
  const { camera } = useThree();
  const materials = useMemo(() => getSharedDetailMaterials(timeOfDay), [timeOfDay]);

  const unitBox = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const unitCylinder = useMemo(() => new THREE.CylinderGeometry(0.5, 0.5, 1, 12), []);

  useEffect(() => {
    return () => {
      unitBox.dispose();
      unitCylinder.dispose();
    };
  }, [unitBox, unitCylinder]);

  const refs = {
    windowFrames: useRef<THREE.InstancedMesh>(null),
    windowGlassUnlit: useRef<THREE.InstancedMesh>(null),
    windowGlassLit: useRef<THREE.InstancedMesh>(null),
    sunshades: useRef<THREE.InstancedMesh>(null),
    verticalFins: useRef<THREE.InstancedMesh>(null),
    balconySlabs: useRef<THREE.InstancedMesh>(null),
    balconyRails: useRef<THREE.InstancedMesh>(null),
    waterTanks: useRef<THREE.InstancedMesh>(null),
    hvacUnits: useRef<THREE.InstancedMesh>(null),
    solarPanels: useRef<THREE.InstancedMesh>(null),
    rooftopGreenery: useRef<THREE.InstancedMesh>(null),
    entranceCanopies: useRef<THREE.InstancedMesh>(null),
    compoundWalls: useRef<THREE.InstancedMesh>(null),
  };

  const lastCamPos = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastStateKey = useRef("");

  const rebuildBatches = (camPos: THREE.Vector3) => {
    const nearCutoff = detailQuality === "high" ? 260 : 150;
    const medCutoff = detailQuality === "high" ? 560 : 340;
    const dummy = new THREE.Object3D();

    const buckets: Record<keyof typeof refs, DetailTransform[]> = {
      windowFrames: [],
      windowGlassUnlit: [],
      windowGlassLit: [],
      sunshades: [],
      verticalFins: [],
      balconySlabs: [],
      balconyRails: [],
      waterTanks: [],
      hvacUnits: [],
      solarPanels: [],
      rooftopGreenery: [],
      entranceCanopies: [],
      compoundWalls: [],
    };

    for (const entry of entries) {
      if (entry.buildingId === hiddenBuildingId) continue;
      const dist = camPos.distanceTo(entry.worldCenter) - entry.boundingRadius;
      if (dist > medCutoff) continue;

      const isNear = dist <= nearCutoff;
      const d = entry.details;

      // Medium + Near get windows, balconies, fins, canopies, and rooftop tanks/HVAC
      buckets.windowGlassUnlit.push(...d.windowGlassUnlit);
      buckets.windowGlassLit.push(...d.windowGlassLit);
      buckets.balconySlabs.push(...d.balconySlabs);
      buckets.verticalFins.push(...d.verticalFins);

      if (isNear) {
        buckets.windowFrames.push(...d.windowFrames);
        buckets.sunshades.push(...d.sunshades);
        buckets.balconyRails.push(...d.balconyRails);
        buckets.waterTanks.push(...d.waterTanks);
        buckets.hvacUnits.push(...d.hvacUnits);
        buckets.solarPanels.push(...d.solarPanels);
        buckets.rooftopGreenery.push(...d.rooftopGreenery);
        buckets.entranceCanopies.push(...d.entranceCanopies);
        buckets.compoundWalls.push(...d.compoundWalls);
      }
    }

    (Object.keys(refs) as Array<keyof typeof refs>).forEach((key) => {
      applyInstances(refs[key].current, buckets[key], dummy);
    });
  };

  useEffect(() => {
    lastCamPos.current.set(Infinity, Infinity, Infinity);
    lastStateKey.current = `${entries.length}-${hiddenBuildingId ?? "none"}-${detailQuality}`;
    rebuildBatches(camera.position);
  }, [entries, hiddenBuildingId, detailQuality, camera]);

  useFrame(() => {
    const stateKey = `${entries.length}-${hiddenBuildingId ?? "none"}-${detailQuality}`;
    if (
      camera.position.distanceTo(lastCamPos.current) > 16 ||
      stateKey !== lastStateKey.current
    ) {
      lastCamPos.current.copy(camera.position);
      lastStateKey.current = stateKey;
      rebuildBatches(camera.position);
    }
  });

  return (
    <group name="InstancedCityDetails" userData={{ exportToGLB: true }}>
      <instancedMesh
        ref={refs.windowFrames}
        args={[unitBox, materials.windowFrame, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={refs.windowGlassUnlit}
        args={[unitBox, materials.windowGlass, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={refs.windowGlassLit}
        args={[unitBox, materials.litWindowGlass, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={refs.sunshades}
        args={[unitBox, materials.sunshade, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={refs.verticalFins}
        args={[unitBox, materials.fin, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={refs.balconySlabs}
        args={[unitBox, materials.balconySlab, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
      <instancedMesh
        ref={refs.balconyRails}
        args={[unitBox, materials.balconyRail, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={refs.waterTanks}
        args={[unitCylinder, materials.waterTank, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
      />
      <instancedMesh
        ref={refs.hvacUnits}
        args={[unitBox, materials.hvac, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
      />
      <instancedMesh
        ref={refs.solarPanels}
        args={[unitBox, materials.solarPanel, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={refs.rooftopGreenery}
        args={[unitBox, materials.rooftopGreenery, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={refs.entranceCanopies}
        args={[unitBox, materials.fin, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
      />
      <instancedMesh
        ref={refs.compoundWalls}
        args={[unitBox, materials.sunshade, MAX_INSTANCES_PER_BUCKET]}
        frustumCulled={false}
        castShadow
        receiveShadow
      />
    </group>
  );
}
