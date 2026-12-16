import Membership from "../components/membership/Membership";
import { PageHeading } from "../components/shared/UI";

// Reuse the membership controls on a dedicated account route.
export default function MyPlan() {
  // Membership handles checkout and renewal from the same page.
  return (
    <>
      <PageHeading
        title="My plan"
        eyebrow="MEMBERSHIP"
        description="Review your access and manage your subscription."
      />
      <Membership />
    </>
  );
}
