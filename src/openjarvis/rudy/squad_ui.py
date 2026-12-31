def render_squad(self):
        # Implement hierarchical grid layout
        self.render_hierarchical_grid()
        # Display status indicators
        self.display_status_indicators()
        current_route = self.router.current_route
        if current_route:
            self.add_visual_divider(current_route.name)

        hover_state = None
        selected_state = None
        for member in self.squad:
            if member['id'] == hover_state:
                # Apply hover style
                print(f"Hovering over {member['name']}")
            elif member['id'] == selected_state:
                # Apply selected style with select button
                print(f"{member['name']} selected with select button")
            else:
                # Normal style
                print(member['name'])

            # Handle hover logic
            if self.is_hovering(member['id']):
                hover_state = member['id']

            # Handle selection logic
            if self.is_selected(member['id']):
                selected_state = member['id']