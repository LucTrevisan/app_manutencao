import { FolderOpen } from 'lucide-react';
import { Card, PageHeader } from '../components/ui';
import { DocumentsPanel } from '../components/DocumentsPanel';

export default function Documents() {
  return <div>
    <PageHeader title="Documentos e procedimentos" icon={<FolderOpen />} subtitle="Manuais, procedimentos operacionais, planos de lubrificação, diagramas, fichas técnicas, normas, checklists e modelos 3D" />
    <Card><DocumentsPanel showEquipment /></Card>
  </div>;
}
