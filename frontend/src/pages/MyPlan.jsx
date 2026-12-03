import Membership from "../components/Membership";
import { PageHeading } from "../components/UI";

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
