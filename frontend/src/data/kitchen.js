export const appliances = [
  { id: "microwave", name: "Microwave", x: 19, y: 23 },
  { id: "toaster", name: "Toaster", x: 42, y: 25 },
  { id: "rice-cooker", name: "Rice cooker", x: 64, y: 23 },
  { id: "kettle", name: "Kettle", x: 84, y: 23 },
  { id: "blender", name: "Blender", x: 20, y: 46 },
  { id: "air-fryer", name: "Air fryer", x: 43, y: 49 },
  { id: "stove", name: "Stove", x: 74, y: 55 },
  { id: "oven", name: "Oven", x: 74, y: 77 },
];
export const applianceName = Object.fromEntries(
  appliances.map(({ id, name }) => [id, name]),
);
export function kitchenFits(equipment = [], tools) {
  return (
    !Array.isArray(tools) ||
    equipment.every((alternatives) =>
      alternatives.some((id) => tools.includes(id)),
    )
  );
}
export const kitchenDescription = (equipment = []) =>
  equipment.length
    ? equipment
        .map((group) => group.map((id) => applianceName[id]).join(" or "))
        .join(" + ")
    : "No cooking appliance";
