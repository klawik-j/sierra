import { lazy, Suspense } from "react";
import { Navigate, useParams } from "react-router";
import { PageLoader } from "../../core/ui";
import type { GeometryTool } from "./GeometryEditor";

const Editor = lazy(() => import("./GeometryEditor"));
const tools: GeometryTool[] = ["boundary", "exclusion", "split", "merge"];

/** `/fields/:fieldId/:tool`: drawing the outline, an area not treated, a cut or a merge. The editor loads on demand. */
export function FieldGeometryPage() {
  const { fieldId, tool } = useParams();
  if (!fieldId || !tools.includes(tool as GeometryTool)) return <Navigate to="/fields" replace />;
  return (
    <Suspense fallback={<PageLoader />}>
      <Editor fieldId={fieldId} tool={tool as GeometryTool} />
    </Suspense>
  );
}
