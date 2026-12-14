class App:
    def __init__(self, store):
        self.store = store
        # Do not default to 'Online'; status is determined by connection checks
        self.state = None
        
    def update_status(self, state: str):
        """Update the application Online/Offline state indicator.
        
        Args:
            state: Either 'Online' or 'Offline'.
        """
        self.state = state