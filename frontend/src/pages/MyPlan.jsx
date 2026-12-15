import Membership from "../components/membership/Membership";
import { PageHeading } from "../components/shared/UI";

export default function MyPlan() {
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
