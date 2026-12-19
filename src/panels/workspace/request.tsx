import SEO from '../../components/SEO';
import RequestWorkspace from '../../components/workspace/service/RequestWorkspace';

export default function RequestPage() {
  return <><SEO title="Request" description="Order responses, applications and private document operations." noindex />
    <RequestWorkspace />
  </>;
}
