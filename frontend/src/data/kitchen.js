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
// Each equipment group is required, but any one tool within a group will do.
export function kitchenFits(equipment = [], tools) {
  // Each equipment group needs one matching appliance.
  return (
    // Older profiles with no recorded selection can still browse recipes.
    !Array.isArray(tools) ||
    equipment.every((alternatives) =>
      alternatives.some((id) => tools.includes(id)),
    )
  );
}
// Keep the readable equipment list aligned with the groups used for matching.
export const kitchenDescription = (equipment = []) =>
  equipment.length
    ? equipment
        .map((group) => group.map((id) => applianceName[id]).join(" or "))
        .join(" + ")
    : "No cooking appliance";
