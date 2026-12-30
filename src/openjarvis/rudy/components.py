from openjarvis.rudy.ui import html

class RudyStatusBadge(html.Div):
    def __init__(self, status=None, **kwargs):
        super().__init__(**kwargs)
        self.status = status
        self._update()

    def _update(self):
        self.clear()
        if self.status == 'offline':
            self.append(html.Span('Offline', style={'color': 'red'}))
        elif self.status == 'maintenance':
            self.append(html.Span('Maintenance', style={'color': 'yellow'}))
        # 'operational' or null: no status indicator
        self.style['display'] = 'inline-block'
        self.style['padding'] = '4px 8px'
        self.style['border-radius'] = '4px'
        self.style['font-size'] = '12px'
        self.style['font-weight'] = 'bold'